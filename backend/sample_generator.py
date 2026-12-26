import io
import logging
from pathlib import Path
from typing import List, Tuple

import cv2
import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

from backend.database import get_db, get_settings
from backend.duplicate_detector import run_duplicate_detection_pipeline
from backend.ingestion import ingest_image_bytes

logger = logging.getLogger("smart_gallery.sample")

SAMPLE_ASSETS_DIR = Path(__file__).resolve().parent / "sample_assets"


def _pil_to_jpeg_bytes(img: Image.Image, quality: int = 92) -> bytes:
    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="JPEG", quality=quality)
    return buf.getvalue()


def _create_rotated_variant(img: Image.Image, angle_deg: float = 10.0) -> bytes:
    # Rotate around center and slightly crop inside to avoid black border artifacts while keeping geometric rotation
    w, h = img.size
    arr = cv2.cvtColor(np.array(img.convert("RGB")), cv2.COLOR_RGB2BGR)
    mat = cv2.getRotationMatrix2D((w / 2.0, h / 2.0), angle_deg, 1.08)
    rotated = cv2.warpAffine(arr, mat, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)
    # Resize slightly smaller so original keeps higher resolution rank
    rotated_small = cv2.resize(rotated, (int(w * 0.85), int(h * 0.85)), interpolation=cv2.INTER_AREA)
    ok, enc = cv2.imencode(".jpg", rotated_small, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
    return enc.tobytes() if ok else _pil_to_jpeg_bytes(img.rotate(angle_deg))


def _fallback_synthetic_image(color_rgb: Tuple[int, int, int], seed: int) -> bytes:
    rng = np.random.default_rng(seed)
    arr = np.zeros((640, 960, 3), dtype=np.uint8)
    arr[:, :] = color_rgb
    for _ in range(35):
        cx, cy = int(rng.integers(60, 900)), int(rng.integers(60, 580))
        rad = int(rng.integers(20, 95))
        col = tuple(int(c) for c in rng.integers(30, 240, size=3))
        cv2.circle(arr, (cx, cy), rad, col, -1)
    ok, enc = cv2.imencode(".jpg", arr, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
    return enc.tobytes()


def seed_sample_gallery_if_empty() -> int:
    """Seed demonstration photographs and transformation variants if database is empty."""
    with get_db() as conn:
        count = conn.execute("SELECT COUNT(*) FROM images").fetchone()[0]
    if count > 0:
        return 0

    base_files = [
        ("bicycle_beach.jpg", (70, 140, 210), 1),
        ("people_building.jpg", (160, 150, 140), 2),
        ("dog_garden.jpg", (85, 165, 75), 3),
        ("red_car_road.jpg", (195, 55, 55), 4),
        ("birthday_celebration.jpg", (215, 165, 85), 5),
        ("garden_flowers.jpg", (180, 95, 160), 6),
    ]

    loaded_bases: dict[str, bytes] = {}
    items_to_ingest: List[Tuple[str, bytes]] = []

    for fname, fallback_col, seed in base_files:
        asset_path = SAMPLE_ASSETS_DIR / fname
        if asset_path.exists():
            raw = asset_path.read_bytes()
        else:
            raw = _fallback_synthetic_image(fallback_col, seed)
        loaded_bases[fname] = raw
        items_to_ingest.append((fname, raw))

    # 1. Exact duplicate of bicycle_beach.jpg
    items_to_ingest.append(("bicycle_beach_exact_copy.jpg", loaded_bases["bicycle_beach.jpg"]))

    # 2. Resized lower-resolution copy of bicycle_beach.jpg
    with Image.open(io.BytesIO(loaded_bases["bicycle_beach.jpg"])) as im:
        w, h = im.size
        resized = im.resize((max(320, int(w * 0.45)), max(240, int(h * 0.45))), Image.Resampling.LANCZOS)
        items_to_ingest.append(("bicycle_beach_resized_45pct.jpg", _pil_to_jpeg_bytes(resized, quality=76)))

    # 3. Cropped version of red_car_road.jpg (74% region crop)
    with Image.open(io.BytesIO(loaded_bases["red_car_road.jpg"])) as im:
        w, h = im.size
        cropped = im.crop((int(w * 0.08), int(h * 0.14), int(w * 0.84), int(h * 0.90)))
        items_to_ingest.append(("red_car_cropped.jpg", _pil_to_jpeg_bytes(cropped, quality=88)))

    # 4. Brightness & contrast adjusted version of dog_garden.jpg (same dimensions so category is Brightness/Contrast Adjusted)
    with Image.open(io.BytesIO(loaded_bases["dog_garden.jpg"])) as im:
        bright = ImageEnhance.Brightness(im.convert("RGB")).enhance(1.45)
        bright_contrast = ImageEnhance.Contrast(bright).enhance(1.25)
        items_to_ingest.append(("dog_garden_bright_contrast.jpg", _pil_to_jpeg_bytes(bright_contrast, quality=76)))

    # 5. Heavily compressed + soft-blurred version of garden_flowers.jpg
    with Image.open(io.BytesIO(loaded_bases["garden_flowers.jpg"])) as im:
        soft = im.convert("RGB").filter(ImageFilter.GaussianBlur(radius=1.1))
        items_to_ingest.append(("garden_flowers_compressed.jpg", _pil_to_jpeg_bytes(soft, quality=20)))

    # 6. Rotated (10 deg) version of people_building.jpg
    with Image.open(io.BytesIO(loaded_bases["people_building.jpg"])) as im:
        items_to_ingest.append(("people_building_rotated.jpg", _create_rotated_variant(im, angle_deg=10.0)))

    ingested_count = 0
    for fname, raw in items_to_ingest:
        try:
            ingest_image_bytes(raw, fname, is_sample=True, run_clustering=False)
            ingested_count += 1
        except Exception as exc:
            logger.error("Failed seeding sample '%s': %s", fname, exc)

    settings = get_settings()
    run_duplicate_detection_pipeline(
        phash_threshold=int(settings["phash_threshold"]),
        orb_min_inliers=int(settings["orb_min_inliers"]),
        clip_dup_threshold=float(settings["clip_dup_threshold"]),
    )
    logger.info("Seeded %d demonstration photographs.", ingested_count)
    return ingested_count
