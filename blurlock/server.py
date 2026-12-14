import os
import shutil
import socket
import threading
import time
import uuid
import webbrowser
from pathlib import Path
from typing import Callable, Literal

import cv2
import numpy as np
import uvicorn
from fastapi import FastAPI, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .engine import HOME, MODELS, Engine
from .session import Session

SESSIONS = HOME / "sessions"
WEB = Path(__file__).parent / "web"
SESSION_TTL = 24 * 3600

app = FastAPI(docs_url=None, redoc_url=None)
engine = Engine()
LOCAL_HOSTS = {"127.0.0.1", "localhost"}


@app.middleware("http")
async def local_only(request: Request, call_next):
    if request.headers.get("host", "").rsplit(":", 1)[0] not in LOCAL_HOSTS:
        return JSONResponse({"detail": "Forbidden"}, status_code=403)
    response = await call_next(request)
    response.headers.setdefault("Cache-Control", "no-cache")
    return response


class Job:
    def __init__(self):
        self.lock = threading.Lock()
        self.state = {"kind": None, "running": False, "progress": 0.0, "error": None, "result": None}

    def start(self, kind: str, work: Callable[[Callable[[float], None]], object]):
        with self.lock:
            if self.state["running"]:
                raise HTTPException(409, "Another task is still running")
            self.state = {"kind": kind, "running": True, "progress": 0.0, "error": None, "result": None,
                          "started": time.time()}
        threading.Thread(target=self._run, args=(work,), daemon=True).start()
        return self.state

    def _run(self, work):
        def report(p: float):
            self.state["progress"] = p

        try:
            self.state["result"] = work(report)
            self.state["progress"] = 1.0
        except Exception as e:
            self.state["error"] = str(e) or e.__class__.__name__
        finally:
            self.state["running"] = False


job = Job()


class Effect(BaseModel):
    mode: Literal["blur", "pixelate", "solid"] = "blur"
    strength: float = Field(60, ge=0, le=100)
    color: str = "#000000"
    secure: bool = True
    margin: float = Field(0.004, ge=0, le=0.05)
    feather: float = Field(0.002, ge=0, le=0.03)

    def params(self) -> dict:
        c = self.color.lstrip("#")
        rgb = tuple(int(c[i:i + 2], 16) for i in (0, 2, 4)) if len(c) == 6 else (0, 0, 0)
        return {**self.model_dump(), "color": rgb}


class Prompt(BaseModel):
    frame: int
    points: list[tuple[float, float, int]] = []
    box: tuple[float, float, float, float] | None = None


def session(sid: str) -> Session:
    root = SESSIONS / sid
    if not sid.isalnum() or not (root / "meta.json").exists():
        raise HTTPException(404, "Session not found")
    return Session(root)


def frame_index(s: Session, i: int) -> int:
    if not 0 <= i < s.meta["frames"]:
        raise HTTPException(404, "Frame out of range")
    return i


def summary(s: Session) -> dict:
    m = s.meta
    return {
        "id": s.id, "name": m["name"], "kind": m["kind"], "frames": m["frames"], "fps": float(m["fps"]),
        "width": m["width"], "height": m["height"], "pw": m["pw"], "ph": m["ph"],
        "keys": s.keyframes(), "tracked": [int(o) for o in m["tracked"]], "flags": m["flags"],
        "dirtyFrom": m["dirty_from"], "needsTracking": s.needs_tracking(),
    }


def png(mask: np.ndarray) -> Response:
    rgba = np.zeros((*mask.shape, 4), np.uint8)
    rgba[mask] = 255
    return Response(cv2.imencode(".png", rgba)[1].tobytes(), media_type="image/png",
                    headers={"Cache-Control": "no-store"})


def jpeg(img: np.ndarray) -> Response:
    return Response(cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 88])[1].tobytes(),
                    media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@app.get("/api/status")
def status():
    return {"engine": engine.info(), "job": job.state, "qualities": list(MODELS)}


@app.post("/api/quality/{quality}")
def set_quality(quality: str):
    if job.state["running"]:
        raise HTTPException(409, "Wait for the current task to finish")
    try:
        engine.set_quality(quality)
    except ValueError as e:
        raise HTTPException(400, str(e))
    threading.Thread(target=warm_up, daemon=True).start()
    return engine.info()


@app.post("/api/model/pause")
def pause_download():
    engine.pause()
    return engine.info()


@app.post("/api/model/resume")
def resume_download():
    engine.resume()
    threading.Thread(target=warm_up, daemon=True).start()
    return engine.info()


@app.delete("/api/model/{quality}")
def delete_model(quality: str):
    if job.state["running"]:
        raise HTTPException(409, "Wait for the current task to finish")
    try:
        engine.delete(quality)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return engine.info()


@app.post("/api/open")
async def open_file(file: UploadFile):
    uploads = SESSIONS / "_uploads"
    uploads.mkdir(parents=True, exist_ok=True)
    tmp = uploads / uuid.uuid4().hex
    with open(tmp, "wb") as f:
        shutil.copyfileobj(file.file, f, 1 << 20)
    name = Path(file.filename or "media").name
    return job.start("open", lambda report: summary(Session.create(SESSIONS, tmp, name, report)))


@app.get("/api/job")
def job_state():
    return job.state


@app.get("/api/s/{sid}")
def get_session(sid: str):
    return summary(session(sid))


@app.get("/api/s/{sid}/frame/{i}.jpg")
def get_frame(sid: str, i: int):
    s = session(sid)
    return FileResponse(s.frame_path(frame_index(s, i)), headers={"Cache-Control": "max-age=3600"})


@app.get("/api/s/{sid}/mask/{obj}/{i}.png")
def get_mask(sid: str, obj: int, i: int):
    s = session(sid)
    mask = s.mask(obj, frame_index(s, i))
    if mask is None:
        raise HTTPException(404, "No mask")
    return png(mask)


@app.post("/api/s/{sid}/segment")
def segment(sid: str, prompt: str = Form(), base: UploadFile | None = None):
    s = session(sid)
    p = Prompt.model_validate_json(prompt)
    i = frame_index(s, p.frame)
    if not p.points and p.box is None:
        raise HTTPException(400, "Add a point or a box")
    base_mask = decode_mask(base.file.read()) if base else None
    mask = engine.segment(f"{sid}/{i}", s.frame_path(i), [list(x) for x in p.points],
                          list(p.box) if p.box else None, base_mask)
    return png(mask)


def decode_mask(data: bytes) -> np.ndarray:
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED)
    if img is None:
        raise HTTPException(400, "Invalid mask image")
    return (img[:, :, -1] if img.ndim == 3 else img) > 127


@app.put("/api/s/{sid}/key/{obj}/{i}")
async def put_key(sid: str, obj: int, i: int, request: Request):
    s = session(sid)
    data = await request.body()
    mask = decode_mask(data) if data else None
    if mask is not None and mask.shape != (s.meta["ph"], s.meta["pw"]):
        raise HTTPException(400, "Mask size does not match the frame")
    s.set_key(obj, frame_index(s, i), mask)
    return summary(s)


@app.delete("/api/s/{sid}/object/{obj}")
def delete_object(sid: str, obj: int):
    s = session(sid)
    s.delete_object(obj)
    return summary(s)


@app.post("/api/s/{sid}/track")
def track(sid: str):
    s = session(sid)
    if not s.keyframes():
        raise HTTPException(400, "Select something to hide first")

    def work(report):
        s.track(engine, report)
        return summary(s)

    return job.start("track", work)


@app.post("/api/s/{sid}/preview/{i}")
def preview(sid: str, i: int, effect: Effect):
    s = session(sid)
    return jpeg(s.preview(frame_index(s, i), effect.params()))


@app.post("/api/s/{sid}/export")
def export(sid: str, effect: Effect):
    s = session(sid)
    if s.needs_tracking():
        raise HTTPException(409, "Track the video first so every frame is covered")
    if not s.keyframes():
        raise HTTPException(400, "Select something to hide first")
    return job.start("export", lambda report: {"file": s.export(effect.params(), report).name})


@app.get("/api/s/{sid}/download")
def download(sid: str, file: str = Query(pattern=r"^export\.\w+$"), name: str = ""):
    s = session(sid)
    path = s.root / file
    if not path.exists():
        raise HTTPException(404, "Export not found")
    return FileResponse(path, filename=s.export_name(name))


@app.exception_handler(ValueError)
def value_error(_, e: ValueError):
    return JSONResponse({"detail": str(e)}, status_code=400)


app.mount("/", StaticFiles(directory=WEB, html=True), name="web")


def warm_up():
    try:
        engine.model()
    except Exception:
        pass


def load_if_downloaded():
    if engine.models()[engine.quality]["state"] == "downloaded":
        warm_up()
    else:
        engine.status = "paused"


def clean_old_sessions():
    if not SESSIONS.exists():
        return
    cutoff = time.time() - SESSION_TTL
    for d in SESSIONS.iterdir():
        if d.is_dir() and d.stat().st_mtime < cutoff:
            shutil.rmtree(d, ignore_errors=True)


def free_port(preferred: int = 7777) -> int:
    for port in (preferred, 0):
        with socket.socket() as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind(("127.0.0.1", port))
                return sock.getsockname()[1]
            except OSError:
                continue
    raise RuntimeError("No free port")


def main():
    clean_old_sessions()
    threading.Thread(target=load_if_downloaded, daemon=True).start()
    port = free_port()
    url = f"http://127.0.0.1:{port}"
    print(f"\n  BlurLock is running at {url}\n  Keep this window open. Press Ctrl+C to quit.\n", flush=True)
    threading.Timer(1.0, webbrowser.open, (url,)).start()
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning", timeout_graceful_shutdown=2)
    os._exit(0)
