import cv2
import numpy as np

SECURE_CELLS_ACROSS = 12


def guided_filter(guide: np.ndarray, src: np.ndarray, r: int, eps: float) -> np.ndarray:
    k = (2 * r + 1, 2 * r + 1)
    mean_i = cv2.boxFilter(guide, -1, k)
    mean_p = cv2.boxFilter(src, -1, k)
    cov = cv2.boxFilter(guide * src, -1, k) - mean_i * mean_p
    var = cv2.boxFilter(guide * guide, -1, k) - mean_i * mean_i
    a = cov / (var + eps)
    b = mean_p - a * mean_i
    return cv2.boxFilter(a, -1, k) * guide + cv2.boxFilter(b, -1, k)


def refine_mask(mask: np.ndarray, image: np.ndarray) -> np.ndarray:
    h, w = image.shape[:2]
    m = cv2.resize(mask.astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR)
    if not m.any():
        return m > 0.5
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255
    r = max(2, round(max(h, w) * 0.004))
    snapped = guided_filter(gray, m, r, 1e-3) > 0.5
    return snapped | (m > 0.5)


def coverage(mask: np.ndarray, margin: float, feather: float) -> np.ndarray:
    long_side = max(mask.shape)
    pad = round(long_side * margin)
    m = mask.astype(np.uint8)
    if pad > 0:
        m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * pad + 1, 2 * pad + 1)))
    alpha = m.astype(np.float32)
    soft = long_side * feather
    if soft >= 0.5:
        alpha = np.maximum(alpha, np.clip(cv2.GaussianBlur(alpha, (0, 0), soft) * 2, 0, 1))
    return alpha


def _cell(long_side: int, strength: float) -> int:
    return max(2, round(long_side * 0.06 * strength / 100))


def _pixelate(img: np.ndarray, x0: int, y0: int, cell: int, noise: float, seed: int) -> np.ndarray:
    h, w = img.shape[:2]
    sw, sh = -(-w // cell), -(-h // cell)
    padded = cv2.copyMakeBorder(img, 0, sh * cell - h, 0, sw * cell - w, cv2.BORDER_REPLICATE)
    small = cv2.resize(padded, (sw, sh), interpolation=cv2.INTER_AREA).astype(np.float32)
    if noise:
        rng = np.random.default_rng(seed)
        field = rng.normal(0, noise, (y0 // cell + sh, x0 // cell + sw, 1)).astype(np.float32)
        small += field[y0 // cell:, x0 // cell:]
    return np.clip(small, 0, 255), padded.shape[:2]


def apply_effect(image: np.ndarray, alpha: np.ndarray, mode: str = "blur", strength: float = 60,
                 color=(0, 0, 0), secure: bool = True, seed: int = 7) -> np.ndarray:
    ys, xs = np.nonzero(alpha)
    if not len(ys):
        return image.copy()
    h, w = image.shape[:2]
    long_side = max(h, w)
    cell = _cell(long_side, strength)
    if secure:
        subject = max(ys.max() - ys.min(), xs.max() - xs.min()) + 1
        cell = max(cell, round(long_side * 0.012), round(subject / SECURE_CELLS_ACROSS))
    pad = cell * 3
    x0 = max(0, (xs.min() - pad) // cell * cell)
    y0 = max(0, (ys.min() - pad) // cell * cell)
    x1, y1 = min(w, xs.max() + pad + 1), min(h, ys.max() + pad + 1)
    crop = image[y0:y1, x0:x1]
    ch, cw = crop.shape[:2]

    if mode == "solid":
        fx = np.empty_like(crop)
        fx[:] = color[::-1]
    elif mode == "pixelate":
        small, (ph, pw) = _pixelate(crop, x0, y0, cell, 10 if secure else 0, seed)
        fx = cv2.resize(small.astype(np.uint8), (pw, ph), interpolation=cv2.INTER_NEAREST)[:ch, :cw]
    elif mode == "blur":
        if secure:
            small, (ph, pw) = _pixelate(crop, x0, y0, cell, 8, seed)
            base = cv2.resize(small, (pw, ph), interpolation=cv2.INTER_LINEAR)[:ch, :cw]
            fx = cv2.GaussianBlur(base, (0, 0), cell * 0.7)
        else:
            fx = cv2.GaussianBlur(crop.astype(np.float32), (0, 0), cell * 0.5)
    else:
        raise ValueError(f"unknown mode {mode}")

    a = alpha[y0:y1, x0:x1, None]
    out = image.copy()
    out[y0:y1, x0:x1] = np.clip(crop * (1 - a) + fx.astype(np.float32) * a + 0.5, 0, 255).astype(np.uint8)
    return out
