import re
import subprocess

import cv2
import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageOps

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff", ".heic", ".heif"}

try:
    from pillow_heif import register_heif_opener

    register_heif_opener()
except ImportError:
    pass


def load_image(path) -> np.ndarray:
    img = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    return cv2.cvtColor(np.asarray(img), cv2.COLOR_RGB2BGR)


def even_fit(w: int, h: int, max_side: int) -> tuple[int, int]:
    s = min(1.0, max_side / max(w, h))
    return max(2, round(w * s / 2) * 2), max(2, round(h * s / 2) * 2)


def probe_video(path) -> dict:
    err = subprocess.run([FFMPEG, "-hide_banner", "-i", str(path)], capture_output=True, text=True).stderr
    video = next((l for l in err.splitlines() if "Video:" in l), None)
    if not video:
        raise ValueError("No video stream found")
    fps = re.search(r"([\d.]+) fps", video) or re.search(r"([\d.]+) tbr", video)
    dur = re.search(r"Duration: (\d+):(\d+):([\d.]+)", err)
    first = subprocess.run(
        [FFMPEG, "-v", "error", "-i", str(path), "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"],
        capture_output=True,
    ).stdout
    frame = cv2.imdecode(np.frombuffer(first, np.uint8), cv2.IMREAD_COLOR)
    if frame is None:
        raise ValueError("Could not decode video")
    h, w = frame.shape[:2]
    return {
        "fps": fps.group(1) if fps else "30",
        "width": w,
        "height": h,
        "duration": int(dur[1]) * 3600 + int(dur[2]) * 60 + float(dur[3]) if dur else 0,
        "audio": "Audio:" in err,
    }


def read_frames(path, fps: str, width: int, height: int, size: tuple[int, int] | None = None):
    w, h = size or (width, height)
    vf = f"fps={fps}" + (f",scale={w}:{h}:flags=area" if size else "")
    proc = subprocess.Popen(
        [FFMPEG, "-v", "error", "-i", str(path), "-vf", vf, "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
        stdout=subprocess.PIPE,
    )
    n = w * h * 3
    try:
        while True:
            buf = proc.stdout.read(n)
            if len(buf) < n:
                break
            yield np.frombuffer(buf, np.uint8).reshape(h, w, 3)
    finally:
        proc.stdout.close()
        proc.kill()
        proc.wait()


class VideoWriter:
    def __init__(self, out, source, fps: str, width: int, height: int):
        self.proc = subprocess.Popen(
            [
                FFMPEG, "-y", "-v", "error",
                "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{width}x{height}", "-r", fps, "-i", "-",
                "-i", str(source),
                "-map", "0:v", "-map", "1:a:0?",
                "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "192k",
                "-map_metadata", "-1", "-map_chapters", "-1", "-movflags", "+faststart",
                str(out),
            ],
            stdin=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )

    def write(self, frame: np.ndarray):
        self.proc.stdin.write(np.ascontiguousarray(frame).tobytes())

    def close(self):
        self.proc.stdin.close()
        err = self.proc.stderr.read().decode()
        if self.proc.wait() != 0:
            raise RuntimeError(f"Video encoding failed: {err[-400:]}")
