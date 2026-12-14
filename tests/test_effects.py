import numpy as np

from blurlock.effects import apply_effect, coverage, refine_mask


def scene():
    rng = np.random.default_rng(0)
    img = rng.integers(0, 256, (120, 160, 3), dtype=np.uint8)
    mask = np.zeros((120, 160), bool)
    mask[40:80, 50:110] = True
    return img, mask


def test_coverage_is_full_inside_mask_and_grows_with_margin():
    _, mask = scene()
    alpha = coverage(mask, margin=0.05, feather=0.01)
    assert alpha[mask].min() == 1.0
    assert (alpha == 1).sum() > mask.sum()
    assert alpha[0, 0] == 0


def test_refine_never_shrinks_mask():
    img, mask = scene()
    assert refine_mask(mask, img)[mask].all()


def test_effects_replace_masked_pixels_and_keep_the_rest():
    img, mask = scene()
    alpha = coverage(mask, 0.0, 0.0)
    for mode in ("blur", "pixelate", "solid"):
        for secure in (True, False):
            out = apply_effect(img, alpha, mode, 60, (0, 0, 0), secure)
            assert np.array_equal(out[~mask], img[~mask])
            changed = np.abs(out[mask].astype(int) - img[mask].astype(int)).mean()
            assert changed > 40, (mode, secure, changed)


def test_secure_blur_output_does_not_depend_on_fine_detail():
    img, mask = scene()
    alpha = coverage(mask, 0.0, 0.0)
    flipped = img.copy()
    flipped[mask] = 255 - flipped[mask]
    flipped[mask] = np.roll(flipped[mask], 1, axis=0)
    a = apply_effect(img, alpha, "blur", 80, secure=True).astype(int)
    b = apply_effect(flipped, alpha, "blur", 80, secure=True).astype(int)
    assert np.abs(a[mask] - b[mask]).mean() < 8


def test_solid_uses_rgb_color():
    img, mask = scene()
    out = apply_effect(img, coverage(mask, 0, 0), "solid", color=(255, 0, 0))
    assert (out[mask] == [0, 0, 255]).all()
