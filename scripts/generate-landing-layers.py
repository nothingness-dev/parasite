#!/usr/bin/env python3
"""Extract multilayer landing sprites from public/art/landing-station.webp.

The painted ships and eye stay in the base artwork (so reduced-motion and
canvas-failure states keep the original scene).  These layers are drawn only
while ambient motion runs:

* ship-*.webp   alpha-matted ships, cut out by connected-component matting
* patch-*.webp  feathered inpainted sky that covers each painted ship
* eye-*.webp    textured flesh for the two lids plus the glowing iris slit

Run from the repository root:  python3 scripts/generate-landing-layers.py
Requires Pillow, NumPy and SciPy (build-time only, not runtime deps).
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
ART = ROOT / "public/art/landing-station.webp"
OUT = ROOT / "public/art/landing-layers"

# Tight painted boxes, normalised to the 2048x1152 artwork.
SHIPS = {
    "left": (0.348, 0.529, 0.374, 0.557),
    "low": (0.441, 0.734, 0.471, 0.766),
    "right": (0.743, 0.643, 0.776, 0.680),
    "far": (0.953, 0.498, 0.980, 0.527),
}
EYE = (0.652, 0.361, 0.669, 0.431)


def box_px(box, w, h, grow_x=0.0, grow_y=0.0):
    bw, bh = box[2] - box[0], box[3] - box[1]
    return (
        max(0, int((box[0] - bw * grow_x) * w)),
        max(0, int((box[1] - bh * grow_y) * h)),
        min(w, int((box[2] + bw * grow_x) * w)),
        min(h, int((box[3] + bh * grow_y) * h)),
    )


def ship_matte(crop, tight, threshold=70):
    """Alpha matte keeping only the connected bright ship, not the stars."""
    rgb = np.asarray(crop).astype(np.int16)
    lum = rgb.max(axis=2)
    warm = rgb[:, :, 0] - rgb[:, :, 2]
    seed = (lum > threshold) | ((rgb[:, :, 0] > threshold + 34) & (warm > 30))
    seed = ndimage.binary_opening(seed, iterations=1)
    seed = ndimage.binary_closing(seed, iterations=1)
    grown = ndimage.binary_dilation(seed, iterations=2)
    labels, count = ndimage.label(grown)
    keep = np.zeros_like(seed)
    tx0, ty0, tx1, ty1 = tight
    for label in range(1, count + 1):
        region = labels == label
        if region[ty0:ty1, tx0:tx1].sum() > 24:
            keep |= region & ndimage.binary_dilation(seed, iterations=1)
    keep = ndimage.binary_fill_holes(keep)
    # Never lift neighbouring station structure that happens to share the
    # crop: the ship lives inside its tight box plus a small margin.
    margin_x = int((tx1 - tx0) * 0.22)
    margin_y = int((ty1 - ty0) * 0.30)
    allowed = np.zeros_like(keep)
    allowed[max(0, ty0 - margin_y):ty1 + 4,
            max(0, tx0 - margin_x):tx1 + margin_x] = True
    keep &= allowed
    # Soft 1px edge, but keep the hull itself fully opaque.
    alpha = ndimage.gaussian_filter(keep.astype(np.float32), 0.65)
    alpha = np.clip((alpha - 0.08) / 0.72, 0, 1)
    return keep, alpha


def ship_ellipse(shape, tight, grow=1.0):
    """Rotated ellipse hugging the diagonal hull (nose up-right)."""
    h, w = shape
    cx, cy = (tight[0] + tight[2]) / 2, (tight[1] + tight[3]) / 2
    a = (tight[2] - tight[0]) * 0.60 * grow
    b = (tight[3] - tight[1]) * 0.66 * grow
    yy, xx = np.mgrid[0:h, 0:w]
    dx, dy = xx - cx, yy - cy
    angle = -0.48
    along = dx * np.cos(angle) + dy * np.sin(angle)
    across = -dx * np.sin(angle) + dy * np.cos(angle)
    return np.sqrt((along / a) ** 2 + (across / b) ** 2)


def inpaint(crop, mask, horizon=False):
    """Harmonic inpainting from the patch boundary, plus grain and stars.

    For the ship over Earth's limb, the bright horizon line is redrawn
    through the patch along its fitted slope so it does not break.
    """
    img = np.asarray(crop).astype(np.float32)
    filled = img.copy()
    for y in range(img.shape[0]):
        row_mask = mask[y]
        if row_mask.all():
            filled[y] = img[y].mean(axis=0)
        elif row_mask.any():
            xs = np.flatnonzero(~row_mask)
            for channel in range(3):
                filled[y, :, channel] = np.interp(
                    np.arange(img.shape[1]), xs, img[y, xs, channel]
                )
    for _ in range(900):
        neighbours = (
            np.roll(filled, 1, axis=0) + np.roll(filled, -1, axis=0)
            + np.roll(filled, 1, axis=1) + np.roll(filled, -1, axis=1)
        ) / 4
        filled = np.where(mask[..., None], neighbours, filled)
    rng = np.random.default_rng(7)
    grain = rng.normal(0, 2.6, filled.shape[:2])[..., None]
    out = np.where(mask[..., None], filled + grain, img)
    if horizon:
        h, w = mask.shape
        yy, xx = np.mgrid[0:h, 0:w]
        # Bright limb line through this crop, fitted from the artwork.
        line_y = 113 - 0.13 * xx
        dist = np.abs(yy - line_y)
        glow = np.exp(-(dist ** 2) / (2 * 7.0 ** 2))
        core = np.exp(-(dist ** 2) / (2 * 1.8 ** 2))
        warm = np.array([232.0, 122.0, 56.0])
        blend = np.clip(glow * 0.32 + core * 0.55, 0, 1) * mask
        out = out * (1 - blend[..., None]) + warm * blend[..., None]
        # Below the limb the patch must read as Earth's lit surface, not
        # dark sky: warm at the horizon cooling into blue-violet cloud.
        below = np.clip((yy - line_y) / 20, 0, 1) * mask
        earth = (np.array([246.0, 146.0, 78.0]) * (1 - below[..., None])
                 + np.array([74.0, 64.0, 98.0]) * below[..., None])
        out = out * (1 - below[..., None] * 0.88) + (earth + grain * 3) * below[..., None] * 0.88
    ys, xs = np.nonzero(mask)
    if len(xs):
        picks = rng.choice(len(xs), size=min(26, len(xs)), replace=False)
        for pick in picks:
            y, x = ys[pick], xs[pick]
            brightness = rng.uniform(90, 210)
            out[y, x] = rng.choice([
                (brightness, brightness, brightness),
                (brightness * 0.75, brightness * 0.88, brightness),
                (brightness, brightness * 0.82, brightness * 0.62),
            ])
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))


def feather_alpha(size, inner=0.58):
    w, h = size
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.sqrt(((xx - w / 2) / (w / 2)) ** 2 + ((yy - h / 2) / (h / 2)) ** 2)
    alpha = np.clip((1 - d) / (1 - inner), 0, 1)
    alpha = alpha * alpha * (3 - 2 * alpha)
    return (alpha * 255).astype(np.uint8)


def save_rgba(rgb, alpha, name):
    rgba = rgb.convert("RGBA")
    rgba.putalpha(Image.fromarray(alpha))
    rgba.save(OUT / name, quality=94, method=6)
    print(name, rgba.size)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    art = Image.open(ART).convert("RGB")
    w, h = art.size

    for name, box in SHIPS.items():
        crop_box = box_px(box, w, h, grow_x=0.95, grow_y=1.15)
        crop = art.crop(crop_box)
        tight = (
            int(box[0] * w) - crop_box[0],
            int(box[1] * h) - crop_box[1],
            int(box[2] * w) - crop_box[0],
            int(box[3] * h) - crop_box[1],
        )
        mask, alpha = ship_matte(crop, tight, {'left': 56, 'low': 68, 'right': 90, 'far': 76}[name])
        # Fill dark hull gaps the brightness matte misses with a tight
        # rotated ellipse; the patch below uses the same silhouette.
        ellipse = ship_ellipse(alpha.shape, tight)
        alpha = np.maximum(alpha, np.clip((1 - ellipse) / 0.16, 0, 1) * 0.97)
        save_rgba(crop, (alpha * 255).astype(np.uint8), f"ship-{name}.webp")
        dilated = (ship_ellipse(alpha.shape, tight, grow=0.82) < 1) | ndimage.binary_dilation(mask, iterations=2)
        patch = inpaint(crop, dilated, horizon=(name == 'right'))
        # Alpha follows the ship silhouette (feathered), so the patch only
        # replaces the painted ship and leaves stars/horizon untouched.
        patch_alpha = ndimage.gaussian_filter(dilated.astype(np.float32), 5.0 if name == 'right' else 2.6)
        patch_alpha = np.clip((patch_alpha - 0.03) / 0.58, 0, 1)
        save_rgba(patch, (patch_alpha * 255).astype(np.uint8), f"patch-{name}.webp")
        print(
            f"  {name}: box=({crop_box[0]/w:.4f},{crop_box[1]/h:.4f},"
            f"{crop_box[2]/w:.4f},{crop_box[3]/h:.4f})"
        )

    # Eye layers: flesh either side of the slit, plus the slit itself.
    for name, box in {
        "eye-lid-left": (0.620, 0.330, 0.663, 0.465),
        "eye-lid-right": (0.658, 0.330, 0.701, 0.465),
    }.items():
        crop = art.crop(box_px(box, w, h))
        alpha = np.full((crop.height, crop.width), 255, np.uint8)
        save_rgba(crop, alpha, f"{name}.webp")
        print(f"  {name}: box={box}")

    crop_box = box_px(EYE, w, h, grow_x=1.4, grow_y=0.22)
    crop = art.crop(crop_box)
    rgb = np.asarray(crop).astype(np.float32)
    red = rgb[:, :, 0]
    alpha = np.clip((red - 34) / 130, 0, 1)
    alpha *= np.clip((red - rgb[:, :, 2] - 8) / 70, 0, 1)
    alpha = ndimage.gaussian_filter(alpha, 0.6)
    save_rgba(crop, (np.clip(alpha, 0, 1) * 255).astype(np.uint8), "eye-iris.webp")
    print(
        f"  eye-iris: box=({crop_box[0]/w:.4f},{crop_box[1]/h:.4f},"
        f"{crop_box[2]/w:.4f},{crop_box[3]/h:.4f})"
    )


if __name__ == "__main__":
    main()
