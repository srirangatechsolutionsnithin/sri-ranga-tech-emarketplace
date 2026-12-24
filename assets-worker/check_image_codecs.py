#!/usr/bin/env python3
"""Fail fast if the asset worker cannot decode its supported image formats."""
import base64
import io
import sys

import PIL
import numpy  # also required by process_image.py
from PIL import Image

# A synthetic 2x2 AVIF encoded independently of the runtime being checked.
# Checking an actual decode (not just a registered extension) detects missing libavif support.
AVIF_SAMPLE = (
    "AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAA"
    "cGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAA"
    "KAAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAA"
    "FGlzcGUAAAAAAAAAAgAAAAIAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEA"
    "DQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAMG1kYXQSAAoIGAA2iAhoNCAyGhTHh4ZlAgggnlAA"
    "AABIWtlc1jTDVKaLegXg"
)


def check_codecs():
    for fmt in ("AVIF", "JPEG", "PNG", "WEBP"):
        try:
            if fmt == "AVIF":
                data = io.BytesIO(base64.b64decode(AVIF_SAMPLE))
            else:
                # The worker also writes PNG and WebP derivatives, so exercise the encoders.
                data = io.BytesIO()
                Image.new("RGB", (2, 2), (80, 120, 160)).save(data, fmt)
                data.seek(0)
            with Image.open(data) as decoded:
                decoded.load()
                if decoded.format != fmt or decoded.size != (2, 2):
                    raise ValueError("unexpected decoded format or dimensions")
        except Exception as exc:
            raise RuntimeError(f"{fmt} codec unavailable: {type(exc).__name__}: {exc}") from exc


if __name__ == "__main__":
    try:
        check_codecs()
    except RuntimeError as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
    print(f"Pillow {PIL.__version__}: AVIF, JPEG, PNG and WebP codecs OK")
