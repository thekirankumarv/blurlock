import json
import re
import shutil
import time
import uuid
from pathlib import Path

import cv2
import numpy as np

from . import media
from .effects import apply_effect, coverage, refine_mask

PREVIEW_SIDE = {"image": 1600, "video": 1280}
HOLD_SECONDS = 0.5


def read_mask(path: Path) -> np.ndarray | None:
    m = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
    if m is None:
        return None
    if m.ndim == 3:
        m = m[:, :, -1]
    return m > 127


def write_mask(path: Path, mask: np.ndarray):
    path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(path), mask.astype(np.uint8) * 255)


class Session:
    def __init__(self, root: Path):
        self.root = root
        self.meta = json.loads((root / "meta.json").read_text())

    @property
    def id(self):
        return self.root.name

    def save(self):
        (self.root / "meta.json").write_text(json.dumps(self.meta))

    @classmethod
    def create(cls, base: Path, upload: Path, name: str, progress=lambda p: None) -> "Session":
        root = base / uuid.uuid4().hex[:12]
        (root / "frames").mkdir(parents=True)
        src = root / f"source{Path(name).suffix.lower()}"
        shutil.move(upload, src)
        kind = "image" if src.suffix in media.IMAGE_EXT else "video"
        meta = {"name": name, "kind": kind, "source": src.name, "created": time.time(),
                "flags": [], "tracked": {}, "dirty_from": None}
        if kind == "image":
            img = media.load_image(src)
            h, w = img.shape[:2]
            pw, ph = media.even_fit(w, h, PREVIEW_SIDE["image"])
            cv2.imwrite(str(root / "frames" / "000000.jpg"), cv2.resize(img, (pw, ph), interpolation=cv2.INTER_AREA),
                        [cv2.IMWRITE_JPEG_QUALITY, 95])
            meta.update(width=w, height=h, pw=pw, ph=ph, frames=1, fps="1")
        else:
            info = media.probe_video(src)
            pw, ph = media.even_fit(info["width"], info["height"], PREVIEW_SIDE["video"])
            expected = max(1, info["duration"] * float(info["fps"]))
            n = 0
            for frame in media.read_frames(src, info["fps"], info["width"], info["height"], (pw, ph)):
                cv2.imwrite(str(root / "frames" / f"{n:06d}.jpg"), frame, [cv2.IMWRITE_JPEG_QUALITY, 90])
                n += 1
                progress(min(0.99, n / expected))
            if n == 0:
                shutil.rmtree(root)
                raise ValueError("Could not read any frames from this video")
            meta.update(info, pw=pw, ph=ph, frames=n)
        (root / "meta.json").write_text(json.dumps(meta))
        return cls(root)

    def frame_path(self, i: int) -> Path:
        return self.root / "frames" / f"{i:06d}.jpg"

    def key_path(self, obj: int, i: int) -> Path:
        return self.root / "keys" / str(obj) / f"{i:06d}.png"

    def track_path(self, obj: int, i: int) -> Path:
        return self.root / "masks" / str(obj) / f"{i:06d}.png"

    def keyframes(self) -> dict[int, list[int]]:
        out = {}
        for d in sorted((self.root / "keys").glob("*")):
            frames = sorted(int(p.stem) for p in d.glob("*.png"))
            if frames:
                out[int(d.name)] = frames
        return out

    def objects(self) -> list[int]:
        return sorted(self.keyframes())

    def mask(self, obj: int, i: int) -> np.ndarray | None:
        k = self.key_path(obj, i)
        return read_mask(k if k.exists() else self.track_path(obj, i))

    def set_key(self, obj: int, i: int, mask: np.ndarray | None):
        p = self.key_path(obj, i)
        if mask is None:
            p.unlink(missing_ok=True)
        else:
            write_mask(p, mask)
        if self.meta["kind"] == "video" and str(obj) in self.meta["tracked"]:
            d = self.meta["dirty_from"]
            self.meta["dirty_from"] = i if d is None else min(d, i)
        self.save()

    def delete_object(self, obj: int):
        shutil.rmtree(self.root / "keys" / str(obj), ignore_errors=True)
        shutil.rmtree(self.root / "masks" / str(obj), ignore_errors=True)
        self.meta["tracked"].pop(str(obj), None)
        self.save()

    def needs_tracking(self) -> bool:
        if self.meta["kind"] == "image":
            return False
        return self.meta["dirty_from"] is not None or any(str(o) not in self.meta["tracked"] for o in self.objects())

    def track(self, engine, progress=lambda p: None):
        keys = self.keyframes()
        if not keys:
            raise ValueError("Select something to hide first")
        n = self.meta["frames"]
        start = self.meta["dirty_from"]
        if start is None:
            start = min(f for frames in keys.values() for f in frames)
        prompts = {o: {f: read_mask(self.key_path(o, f)) for f in frames} for o, frames in keys.items()}
        for o, frames in prompts.items():
            if start not in frames and str(o) in self.meta["tracked"]:
                tracked = read_mask(self.track_path(o, start))
                frames[start] = tracked if tracked is not None else np.zeros((self.meta["ph"], self.meta["pw"]), bool)

        flags = set()
        hold_max = max(1, round(float(self.meta["fps"]) * HOLD_SECONDS))
        last = {}
        done = 0
        total = n + 1
        paths = [self.frame_path(i) for i in range(n)]
        prev_f = None
        for f, masks in engine.track(paths, prompts, start, backward=True):
            if prev_f is not None and abs(f - prev_f) != 1:
                last.clear()
            prev_f = f
            for o, m in masks.items():
                area = int(m.sum())
                good, held = last.get(o, (None, 0))
                good_area = int(good.sum()) if good is not None else 0
                if good_area and area < 0.15 * good_area and held < hold_max:
                    m = good
                    flags.add(f)
                    last[o] = (good, held + 1)
                else:
                    if good_area and area > 2.5 * good_area:
                        flags.add(f)
                    last[o] = (m, 0) if area else (None, 0)
                write_mask(self.track_path(o, f), m)
            done += 1
            progress(min(1.0, done / total))

        for o in keys:
            self.meta["tracked"][str(o)] = True
        self.meta["flags"] = sorted(flags)
        self.meta["dirty_from"] = None
        self.save()

    def union_mask(self, i: int) -> np.ndarray:
        shape = (self.meta["ph"], self.meta["pw"])
        out = np.zeros(shape, bool)
        near = [i] if self.meta["kind"] == "image" else [j for j in (i - 1, i, i + 1) if 0 <= j < self.meta["frames"]]
        for o in self.objects():
            for j in near:
                m = self.mask(o, j)
                if m is not None:
                    out |= m
        return out

    def render(self, frame: np.ndarray, i: int, fx: dict) -> np.ndarray:
        mask = refine_mask(self.union_mask(i), frame)
        alpha = coverage(mask, fx["margin"], fx["feather"])
        return apply_effect(frame, alpha, fx["mode"], fx["strength"], fx["color"], fx["secure"])

    def preview(self, i: int, fx: dict) -> np.ndarray:
        return self.render(cv2.imread(str(self.frame_path(i))), i, fx)

    def export(self, fx: dict, progress=lambda p: None) -> Path:
        if self.needs_tracking():
            raise ValueError("Track the video first so every frame is covered")
        src = self.root / self.meta["source"]
        m = self.meta
        if m["kind"] == "image":
            ext = src.suffix if src.suffix in {".png", ".jpg", ".jpeg", ".webp"} else ".jpg"
            out = self.root / f"export{ext}"
            cv2.imwrite(str(out), self.render(media.load_image(src), 0, fx), [cv2.IMWRITE_JPEG_QUALITY, 95])
            return out
        out = self.root / "export.mp4"
        writer = media.VideoWriter(out, src, m["fps"], m["width"], m["height"])
        n = 0
        try:
            for i, frame in enumerate(media.read_frames(src, m["fps"], m["width"], m["height"])):
                if i >= m["frames"]:
                    break
                writer.write(self.render(frame, i, fx))
                n += 1
                progress(n / m["frames"])
        finally:
            writer.close()
        if n != m["frames"]:
            out.unlink(missing_ok=True)
            raise RuntimeError(f"Frame count mismatch ({n} vs {m['frames']}); export aborted")
        return out

    def export_name(self, name: str = "") -> str:
        stem = re.sub(r"[^\w\- ]+", "", name).strip() or f"{Path(self.meta['name']).stem}-blurlock"
        if self.meta["kind"] == "video":
            return f"{stem}.mp4"
        ext = Path(self.meta["source"]).suffix
        return f"{stem}{ext if ext in {'.png', '.jpg', '.jpeg', '.webp'} else '.jpg'}"
