import subprocess

import numpy as np

from blurlock import media


def test_export_keeps_every_frame_and_drops_metadata(tmp_path):
    src = tmp_path / "in.mp4"
    subprocess.run(
        [media.FFMPEG, "-v", "error", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=25:duration=2",
         "-metadata", "title=secret", "-pix_fmt", "yuv420p", str(src)],
        check=True,
    )
    info = media.probe_video(src)
    frames = list(media.read_frames(src, info["fps"], info["width"], info["height"]))
    assert len(frames) == 50

    out = tmp_path / "out.mp4"
    writer = media.VideoWriter(out, src, info["fps"], info["width"], info["height"])
    for f in frames:
        writer.write(np.zeros_like(f))
    writer.close()

    assert len(list(media.read_frames(out, info["fps"], 320, 240))) == 50
    probe = subprocess.run([media.FFMPEG, "-hide_banner", "-i", str(out)], capture_output=True, text=True).stderr
    assert "secret" not in probe


def test_export_keeps_audio_and_applies_rotation(tmp_path):
    src = tmp_path / "phone.mp4"
    subprocess.run(
        [media.FFMPEG, "-v", "error", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=30:duration=1",
         "-f", "lavfi", "-i", "sine=duration=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
         "-shortest", str(tmp_path / "flat.mp4")],
        check=True,
    )
    subprocess.run(
        [media.FFMPEG, "-v", "error", "-display_rotation", "90", "-i", str(tmp_path / "flat.mp4"), "-c", "copy", str(src)],
        check=True,
    )
    info = media.probe_video(src)
    assert (info["width"], info["height"]) == (240, 320)
    assert info["audio"]

    out = tmp_path / "out.mp4"
    writer = media.VideoWriter(out, src, info["fps"], info["width"], info["height"])
    for f in media.read_frames(src, info["fps"], info["width"], info["height"]):
        writer.write(f)
    writer.close()
    assert media.probe_video(out)["audio"]
    assert (media.probe_video(out)["width"], media.probe_video(out)["height"]) == (240, 320)
