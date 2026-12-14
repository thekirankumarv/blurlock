import os

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

import contextlib
import threading
import types
import urllib.request
import warnings
from pathlib import Path

import cv2
import numpy as np
import torch
import torch.nn.functional as F

warnings.filterwarnings("ignore", module="sam2")
warnings.filterwarnings("ignore", category=FutureWarning)

import sam2.modeling.sam.transformer as sam_transformer
import sam2.sam2_video_predictor as sam_video
from sam2.build_sam import build_sam2_video_predictor
from sam2.sam2_image_predictor import SAM2ImagePredictor

HOME = Path(os.environ.get("BLURLOCK_HOME", Path.home() / ".blurlock"))
MODEL_URL = "https://dl.fbaipublicfiles.com/segment_anything_2/092824/{}.pt"
MODELS = {
    "fast": ("sam2.1_hiera_tiny", "sam2.1_hiera_t.yaml", 156_008_466),
    "balanced": ("sam2.1_hiera_base_plus", "sam2.1_hiera_b+.yaml", 323_606_802),
    "best": ("sam2.1_hiera_large", "sam2.1_hiera_l.yaml", 898_083_611),
}
MEMORY_WINDOW = 16


class DownloadPaused(Exception):
    pass


def model_path(quality: str) -> Path:
    return HOME / "models" / f"{MODELS[quality][0]}.pt"


def pick_device() -> tuple[torch.device, str, str]:
    if torch.cuda.is_available():
        vram = torch.cuda.get_device_properties(0).total_memory / 2**30
        return torch.device("cuda"), torch.cuda.get_device_name(0), "best" if vram >= 7.5 else "balanced"
    if torch.backends.mps.is_available():
        return torch.device("mps"), "Apple GPU", "balanced"
    return torch.device("cpu"), "CPU", "fast"


class LazyFrames:
    mean = torch.tensor([0.485, 0.456, 0.406])[:, None, None]
    std = torch.tensor([0.229, 0.224, 0.225])[:, None, None]

    def __init__(self, paths: list[Path], size: int):
        self.paths, self.size = paths, size

    def __len__(self):
        return len(self.paths)

    def __getitem__(self, i: int) -> torch.Tensor:
        img = cv2.imread(str(self.paths[i]))[:, :, ::-1]
        img = cv2.resize(img, (self.size, self.size), interpolation=cv2.INTER_CUBIC)
        t = torch.from_numpy(np.ascontiguousarray(img)).permute(2, 0, 1).float() / 255
        return (t - self.mean) / self.std


def _load_lazily(video_path, image_size, **_):
    h, w = cv2.imread(str(video_path[0])).shape[:2]
    return LazyFrames(video_path, image_size), h, w


sam_video.load_video_frames = _load_lazily
sam_video.tqdm = lambda it, **_: it


def _cast(x, dtype):
    if torch.is_tensor(x):
        return x.to(dtype) if x.is_floating_point() else x
    if isinstance(x, (list, tuple)):
        return type(x)(_cast(v, dtype) for v in x)
    if isinstance(x, dict):
        return {k: _cast(v, dtype) for k, v in x.items()}
    return x


def _run_in_half(module: torch.nn.Module):
    module.half()
    forward = module.forward
    module.forward = lambda *a, **k: _cast(forward(*_cast(a, torch.half), **_cast(k, torch.half)), torch.float)


def _plain_attention(q, k, v, dropout_p=0.0, **_):
    return torch.softmax((q @ k.transpose(-1, -2)) * q.shape[-1] ** -0.5, -1) @ v


def _speed_up_for_apple(model):
    sam_transformer.F = types.SimpleNamespace(**{**vars(F), "scaled_dot_product_attention": _plain_attention})
    _run_in_half(model.image_encoder)
    _run_in_half(model.memory_attention)


class Engine:
    def __init__(self):
        self.device, self.device_name, self.quality = pick_device()
        self.status = "idle"
        self.progress = 0.0
        self.error = None
        self.lock = threading.RLock()
        self.paused = threading.Event()
        self._model = None
        self._image = None
        self._image_key = None

    def info(self) -> dict:
        return {"device": self.device_name, "quality": self.quality, "status": self.status,
                "progress": self.progress, "error": self.error, "models": self.models()}

    def models(self) -> dict:
        out = {}
        for quality, (_, _, size) in MODELS.items():
            path = model_path(quality)
            part = path.with_suffix(".part")
            if path.exists():
                out[quality] = {"state": "downloaded", "bytes": path.stat().st_size, "size": size}
            elif part.exists():
                out[quality] = {"state": "partial", "bytes": part.stat().st_size, "size": size}
            else:
                out[quality] = {"state": "missing", "bytes": 0, "size": size}
        return out

    def set_quality(self, quality: str):
        if quality not in MODELS:
            raise ValueError(f"Unknown quality {quality}")
        self.paused.set()
        with self.lock:
            if quality != self.quality:
                self.quality = quality
                self._model = self._image = self._image_key = None
            self.paused.clear()
            if self._model is None:
                self.status, self.error = "idle", None

    def pause(self):
        self.paused.set()

    def resume(self):
        self.paused.clear()

    def delete(self, quality: str):
        if quality not in MODELS:
            raise ValueError(f"Unknown quality {quality}")
        if quality == self.quality:
            self.paused.set()
        with self.lock:
            path = model_path(quality)
            path.unlink(missing_ok=True)
            path.with_suffix(".part").unlink(missing_ok=True)
            if quality == self.quality:
                self._model = self._image = self._image_key = None
                self.status, self.progress, self.error = "paused", 0.0, None

    def _autocast(self):
        if self.device.type == "cuda":
            return torch.autocast("cuda", dtype=torch.bfloat16)
        return contextlib.nullcontext()

    def _download(self, quality: str) -> Path:
        path = model_path(quality)
        if path.exists():
            return path
        path.parent.mkdir(parents=True, exist_ok=True)
        part = path.with_suffix(".part")
        done = part.stat().st_size if part.exists() else 0
        expected = MODELS[quality][2]
        self.progress = done / expected
        if self.paused.is_set():
            raise DownloadPaused
        self.status = "downloading"
        request = urllib.request.Request(MODEL_URL.format(MODELS[quality][0]), headers={"Range": f"bytes={done}-"})
        with urllib.request.urlopen(request, timeout=30) as response:
            if response.status != 206:
                done = 0
            total = done + int(response.headers.get("Content-Length") or expected - done)
            with open(part, "ab" if done else "wb") as f:
                while chunk := response.read(1 << 20):
                    f.write(chunk)
                    done += len(chunk)
                    self.progress = done / total
                    if self.paused.is_set():
                        raise DownloadPaused
        part.rename(path)
        return path

    def model(self):
        with self.lock:
            if self._model is None:
                try:
                    config = MODELS[self.quality][1]
                    checkpoint = self._download(self.quality)
                    self.status = "loading"
                    model = build_sam2_video_predictor(f"configs/sam2.1/{config}", str(checkpoint), device=self.device)
                    if self.device.type == "mps":
                        _speed_up_for_apple(model)
                    self._model, self._image = model, SAM2ImagePredictor(model)
                    self.status, self.error = "ready", None
                except DownloadPaused:
                    self.status = "paused"
                    raise RuntimeError("The AI model download is paused. Resume it from the AI menu at the top right.")
                except Exception as e:
                    self.status, self.error = "error", str(e)
                    raise
            return self._model

    @torch.inference_mode()
    def segment(self, key: str, image_path: Path, points: list, box: list | None,
                base: np.ndarray | None) -> np.ndarray:
        with self.lock, self._autocast():
            self.model()
            if self._image_key != key:
                self._image.set_image(cv2.imread(str(image_path))[:, :, ::-1].copy())
                self._image_key = key

            has_base = base is not None and base.any()
            if box is None and has_base and points:
                ys, xs = np.nonzero(base)
                px = [p[0] for p in points if p[2]]
                py = [p[1] for p in points if p[2]]
                box = [min([xs.min(), *px]), min([ys.min(), *py]), max([xs.max(), *px]), max([ys.max(), *py])]

            mask_input = None
            if has_base:
                low = cv2.resize(base.astype(np.float32), (256, 256), interpolation=cv2.INTER_AREA)
                mask_input = ((low * 2 - 1) * 8)[None]

            masks, scores, _ = self._image.predict(
                point_coords=np.array([p[:2] for p in points], np.float32) if points else None,
                point_labels=np.array([p[2] for p in points], np.int32) if points else None,
                box=np.array(box, np.float32) if box is not None else None,
                mask_input=mask_input,
                multimask_output=len(points) == 1 and box is None and not has_base,
            )
            return masks[int(np.argmax(scores))] > 0

    @torch.inference_mode()
    def track(self, frame_paths: list[Path], prompts: dict[int, dict[int, np.ndarray]], start: int,
              backward: bool):
        with self.lock, self._autocast():
            model = self.model()
            state = model.init_state(frame_paths)
            for obj, frames in prompts.items():
                for f, mask in sorted(frames.items()):
                    model.add_new_mask(state, f, obj, mask)
            for reverse in (False, True) if backward else (False,):
                outputs = state["output_dict_per_obj"].values()
                for out in outputs:
                    out["non_cond_frame_outputs"].clear()
                stale = MEMORY_WINDOW if reverse else -MEMORY_WINDOW
                for f, ids, masks in model.propagate_in_video(state, start_frame_idx=start, reverse=reverse):
                    yield f, {obj: (masks[i, 0] > 0).cpu().numpy() for i, obj in enumerate(ids)}
                    for out in outputs:
                        out["non_cond_frame_outputs"].pop(f + stale, None)
            del state
            if self.device.type == "mps":
                torch.mps.empty_cache()
            elif self.device.type == "cuda":
                torch.cuda.empty_cache()
