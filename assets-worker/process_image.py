#!/usr/bin/env python3
"""Turns one verified product photo into a tight, consistent, delivery-ready set of files. Never touches the original.

  process_image.py --in FILE --out DIR --stem NAME --sizes 320,640,960,1280 --pad 8 --quality 86 --provider none|edge-flood|rembg [--model M] [--max-pixels N]

Prints ONE json line. Nothing is invented: the product is only cropped, padded, centred and resized (never stretched, never upscaled).
  none        keep the photo as it is (opaque); only trim the uniform margin so the product fills the tile.
  edge-flood  remove ONLY background that is connected to the picture border and matches the border colour (a white product surface
              that is not connected to the border is kept). No generative step.
  rembg       optional AI segmentation (BiRefNet and others) when the package and model are installed in the worker image.
"""
import argparse, json, os, sys
from PIL import Image, ImageOps, ImageFilter, ImageDraw
import numpy as np

def fail(code, msg, **kw):
    print(json.dumps({"ok": False, "error": code, "message": msg, **kw})); sys.exit(2)

ap = argparse.ArgumentParser()
ap.add_argument("--in", dest="src", required=True); ap.add_argument("--out", required=True); ap.add_argument("--stem", required=True)
ap.add_argument("--sizes", default="320,640,960,1280"); ap.add_argument("--pad", type=float, default=8); ap.add_argument("--quality", type=int, default=86)
ap.add_argument("--provider", default="none"); ap.add_argument("--model", default="birefnet-general"); ap.add_argument("--max-pixels", type=int, default=50_000_000)
ap.add_argument("--scene", action="store_true", help="Preserve the entire service illustration; never remove or trim its background")
a = ap.parse_args()

Image.MAX_IMAGE_PIXELS = a.max_pixels
try:
    im = Image.open(a.src)
    if im.width * im.height > a.max_pixels: fail("too_many_pixels", "image exceeds the pixel limit")
    im.load()
except Image.DecompressionBombError: fail("too_many_pixels", "decompression bomb guard")
except Exception as e: fail("undecodable", f"cannot decode image: {type(e).__name__}")
# Keep the verified original unchanged; bound the decoded working copy before allocating arrays.
# Large 7000x7000 OEM photos otherwise consume gigabytes in int64 masks and coordinate arrays.
ImageOps.exif_transpose(im, in_place=True)
source_size = im.size
requested = sorted({int(x) for x in a.sizes.split(",") if x})
working_limit = max(2560, max(requested, default=1280))
scaled = max(im.size) > working_limit
if scaled:
    im.thumbnail((working_limit, working_limit), Image.Resampling.LANCZOS, reducing_gap=3.0)
im = im.convert("RGBA")
im0 = im.copy()
W, H = im.size
flags, model = (["large_source_working_copy_scaled"] if scaled else []), ""
TOL = 14

def border_colour(arr):
    edge = np.concatenate([arr[0, :, :3], arr[-1, :, :3], arr[:, 0, :3], arr[:, -1, :3]])
    med = np.median(edge, axis=0)
    spread = np.abs(edge - med).max(axis=1)
    return med, float((spread <= TOL).mean())

arr = np.asarray(im)
has_alpha = bool((arr[:, :, 3] < 250).mean() > 0.001)
bg, uniform = border_colour(arr)
alpha = None

if a.scene:
    pass
elif a.provider == "rembg":
    try:
        import rembg
        sess = rembg.new_session(a.model)
        out = rembg.remove(im, session=sess, post_process_mask=True)
        alpha = np.asarray(out.convert("RGBA"))[:, :, 3].copy(); im = out.convert("RGBA")
        model = f"rembg {getattr(rembg, '__version__', '?')} / {a.model}"
    except ImportError:
        fail("provider_unavailable", "rembg is not installed in this worker image")
elif a.provider == "edge-flood":
    if has_alpha:
        flags.append("already_transparent"); alpha = arr[:, :, 3].copy()
    elif uniform < 0.97:
        flags.append("background_not_uniform_kept")   # a photo/scene background is not safe to cut with a colour rule
    else:
        near = (np.abs(arr[:, :, :3].astype(np.int16) - bg.astype(np.int16)).max(axis=2) <= TOL)
        m = Image.fromarray((near * 255).astype("uint8"), "L")
        pad = Image.new("L", (W + 2, H + 2), 255); pad.paste(m, (1, 1))
        ImageDraw.floodfill(pad, (0, 0), 128, thresh=0)
        bgmask = (np.asarray(pad)[1:-1, 1:-1] == 128)
        a8 = Image.fromarray((~bgmask * 255).astype("uint8"), "L").filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.7))
        alpha = np.asarray(a8).copy()
        im.putalpha(a8)

if a.scene:
    ratio = 1.0; ys, xs = np.array([0, H - 1]), np.array([0, W - 1])
elif alpha is not None:
    fg = alpha > 24
    ratio = float(fg.mean())
    if ratio < 0.02: flags.append("foreground_nearly_empty")
    if ratio > 0.985 and a.provider != "none": flags.append("nothing_removed")
    if a.provider in ("edge-flood", "rembg") and "already_transparent" not in flags and ratio < 0.12: flags.append("large_part_removed_review")
    ys, xs = np.flatnonzero(fg.any(axis=1)), np.flatnonzero(fg.any(axis=0))
else:
    diff = np.abs(arr[:, :, :3].astype(np.int16) - bg.astype(np.int16)).max(axis=2) > TOL if uniform >= 0.97 else np.ones((H, W), bool)
    if uniform < 0.97: flags.append("background_not_uniform_untrimmed")
    ratio = float(diff.mean()); ys, xs = np.flatnonzero(diff.any(axis=1)), np.flatnonzero(diff.any(axis=0))
if len(xs) == 0: fail("empty_foreground", "no product pixels found")
box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
if not a.scene and (box[0] <= 0 or box[1] <= 0 or box[2] >= W or box[3] >= H): flags.append("product_touches_picture_edge")
crop = im.crop(box); cw, ch = crop.size
side = int(round(max(cw, ch) * (1 + 2 * a.pad / 100)))
transparent = alpha is not None
fill = (0, 0, 0, 0) if transparent else tuple(int(v) for v in (bg if uniform >= 0.97 else (255, 255, 255))) + (255,)
canvas = Image.new("RGBA", (side, side), fill)
canvas.paste(crop, ((side - cw) // 2, (side - ch) // 2), crop if transparent else None)
if max(cw, ch) < 300: flags.append("low_resolution")
os.makedirs(a.out, exist_ok=True)
master = os.path.join(a.out, f"{a.stem}.master.png")
canvas.save(master, "PNG", optimize=True)
# a full review-sized, uncropped image of the untouched source composition (never published or upscaled)
bt = im0.copy(); bt.thumbnail((1280, 1280), Image.LANCZOS); bt.save(os.path.join(a.out, f"{a.stem}.before.webp"), "WEBP", quality=80)
variants = []
sizes = sorted({s for s in (int(x) for x in a.sizes.split(",") if x) if s <= side}) or [side]   # never upscale
for s in sizes:
    v = canvas if s == side else canvas.resize((s, s), Image.LANCZOS)
    p = os.path.join(a.out, f"{a.stem}.{s}.webp")
    (v if transparent else v.convert("RGB")).save(p, "WEBP", quality=a.quality, method=6)   # no EXIF/ICC copied
    variants.append({"size": s, "file": os.path.basename(p), "w": s, "h": s})
print(json.dumps({"ok": True, "provider": a.provider, "model": model, "transparent": transparent, "source": list(source_size), "content": [cw, ch], "canvas": side,
                  "foreground_ratio": round(ratio, 4), "flags": flags, "master": {"file": os.path.basename(master), "w": side, "h": side}, "variants": variants}))
