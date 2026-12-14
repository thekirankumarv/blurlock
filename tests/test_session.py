import cv2
import numpy as np

from blurlock.session import Session


class FakeEngine:
    def __init__(self, masks):
        self.masks = masks

    def track(self, paths, prompts, start, backward):
        order = list(range(start, len(paths))) + (list(range(start, -1, -1)) if backward else [])
        for f in order:
            yield f, {1: self.masks[f]}


def make_session(tmp_path, n=12):
    video = tmp_path / "clip.mp4"
    writer = cv2.VideoWriter(str(video), cv2.VideoWriter_fourcc(*"mp4v"), 10, (64, 48))
    for _ in range(n):
        writer.write(np.full((48, 64, 3), 128, np.uint8))
    writer.release()
    return Session.create(tmp_path / "sessions", video, "clip.mp4")


def square():
    m = np.zeros((48, 64), bool)
    m[10:30, 10:30] = True
    return m


def test_tracking_from_middle_covers_every_frame_and_holds_dropouts(tmp_path):
    s = make_session(tmp_path)
    n = s.meta["frames"]
    masks = [square() for _ in range(n)]
    masks[8] = np.zeros_like(masks[8])
    s.set_key(1, 5, square())
    s.track(FakeEngine(masks))

    assert all(s.mask(1, i) is not None and s.mask(1, i).any() for i in range(n))
    assert 8 in s.meta["flags"]
    assert not s.needs_tracking()


def test_editing_after_tracking_requires_retrack(tmp_path):
    s = make_session(tmp_path)
    s.set_key(1, 0, square())
    s.track(FakeEngine([square()] * s.meta["frames"]))
    s.set_key(1, 4, square())
    assert s.needs_tracking() and s.meta["dirty_from"] == 4


def test_export_name_is_sanitized(tmp_path):
    s = make_session(tmp_path)
    assert s.export_name("../../etc/pass:wd") == "etcpasswd.mp4"
    assert s.export_name("") == "clip-blurlock.mp4"
