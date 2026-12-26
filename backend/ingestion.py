import hashlib
import json
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

import cv2
import numpy as np
from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps

from backend.ai_models import ai_manager
from backend.config import (
    ALLOWED_EXTENSIONS,
    MAX_FILE_SIZE_BYTES,
    THUMB_DIR,
    THUMBNAIL_SIZE,
    UPLOAD_DIR,
    ensure_directories,
)
from backend.database import get_db, get_settings, utc_now_iso
from backend.duplicate_detector import compute_image_hashes, run_duplicate_detection_pipeline
from backend.quality_analyzer import analyze_image_quality, extract_image_metadata
from backend.vector_index import vector_index


def _save_thumbnail(pil_img: Image.Image, stored_filename: str) -> str:
    thumb = ImageOps.exif_transpose(pil_img).convert("RGB")
    thumb.thumbnail(THUMBNAIL_SIZE, Image.Resampling.LANCZOS)
    thumb_path = THUMB_DIR / f"{stored_filename}.jpg"
    thumb.save(thumb_path, format="JPEG", quality=85, optimize=True)
    return str(thumb_path)


def ingest_image_bytes(
    raw_bytes: bytes,
    original_filename: str,
    is_sample: bool = False,
    run_clustering: bool = True,
) -> Dict[str, Any]:
    """
    Validate, store, preprocess, extract features (pHash, dHash, CLIP, caption/objects, quality),
    insert into SQLite, refresh FAISS, and optionally run duplicate clustering.
    """
    ensure_directories()

    if not raw_bytes:
        raise ValueError(f"File '{original_filename}' is empty.")
    if len(raw_bytes) > MAX_FILE_SIZE_BYTES:
        raise ValueError(f"File '{original_filename}' exceeds maximum 25 MB limit.")

    ext = Path(original_filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(
            f"Unsupported image format '{ext or 'unknown'}'. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}"
        )

    # Decode via Pillow first to validate image integrity and handle EXIF orientation
    try:
        from io import BytesIO

        with Image.open(BytesIO(raw_bytes)) as img:
            img.verify()
        with Image.open(BytesIO(raw_bytes)) as img_loaded:
            format_name = (img_loaded.format or ext.lstrip(".")).upper()
            pil_img = ImageOps.exif_transpose(img_loaded).convert("RGB")
            width, height = pil_img.size
            metadata = extract_image_metadata(img_loaded, width, height, format_name)
    except Exception as exc:
        raise ValueError(f"Corrupted or unreadable image '{original_filename}': {exc}") from exc

    # Convert RGB PIL -> BGR numpy array for OpenCV
    rgb_arr = np.array(pil_img)
    bgr_img = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2BGR)

    sha256 = hashlib.sha256(raw_bytes).hexdigest()
    unique_id = uuid.uuid4().hex[:12]
    safe_stem = "".join(c if c.isalnum() or c in "-_" else "_" for c in Path(original_filename).stem)[:48]
    stored_filename = f"{unique_id}_{safe_stem}{ext}"
    file_path = UPLOAD_DIR / stored_filename
    file_path.write_bytes(raw_bytes)

    thumb_path = _save_thumbnail(pil_img, stored_filename)
    file_size = len(raw_bytes)

    # 1. Perceptual Hashes (Stage 1 duplicate representations)
    hashes = compute_image_hashes(bgr_img)

    # 2. Image Quality Metrics
    quality = analyze_image_quality(bgr_img, width, height, file_size)

    # 3. Learned CLIP Embedding + Caption + Object Tags + Color Histogram
    clip_vec = ai_manager.encode_image_clip(pil_img)
    clip_blob = clip_vec.tobytes() if clip_vec is not None else None
    color_hist_blob = ai_manager.compute_color_histogram(bgr_img).tobytes()

    caption, caption_source, detected_objects, ocr_text = ai_manager.generate_caption_and_objects(
        pil_img=pil_img,
        bgr_img=bgr_img,
        filename=original_filename,
        clip_vec=clip_vec,
    )

    now_iso = utc_now_iso()
    with get_db() as conn:
        cur = conn.execute(
            """
            INSERT INTO images (
                filename, stored_filename, file_path, thumbnail_path, file_size,
                width, height, format, sha256, phash, phash_rot90, phash_rot180,
                phash_rot270, phash_center, dhash, clip_embedding, color_hist,
                caption, caption_source, detected_objects, ocr_text, metadata_json,
                sharpness_score, clarity_score, resolution_score, visual_quality_score,
                quality_score, quality_metrics_json, is_sample, uploaded_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                original_filename,
                stored_filename,
                str(file_path),
                thumb_path,
                file_size,
                width,
                height,
                format_name,
                sha256,
                hashes["phash"],
                hashes["phash_rot90"],
                hashes["phash_rot180"],
                hashes["phash_rot270"],
                hashes["phash_center"],
                hashes["dhash"],
                clip_blob,
                color_hist_blob,
                caption,
                caption_source,
                json.dumps(detected_objects),
                ocr_text,
                json.dumps(metadata),
                quality["sharpness_score"],
                quality["clarity_score"],
                quality["resolution_score"],
                quality["visual_quality_score"],
                quality["quality_score"],
                json.dumps(quality["quality_metrics"]),
                1 if is_sample else 0,
                now_iso,
            ),
        )
        image_id = int(cur.lastrowid)

    if run_clustering:
        vector_index.rebuild_from_db()
        settings = get_settings()
        run_duplicate_detection_pipeline(
            phash_threshold=int(settings["phash_threshold"]),
            orb_min_inliers=int(settings["orb_min_inliers"]),
            clip_dup_threshold=float(settings["clip_dup_threshold"]),
        )

    return {
        "id": image_id,
        "filename": original_filename,
        "stored_filename": stored_filename,
        "quality_score": quality["quality_score"],
        "caption": caption,
        "caption_source": caption_source,
    }


async def handle_upload_files(files: List[UploadFile]) -> Dict[str, Any]:
    if not files:
        raise HTTPException(status_code=400, detail="No image files provided.")

    uploaded: List[Dict[str, Any]] = []
    errors: List[Dict[str, str]] = []

    for upload in files:
        fname = upload.filename or "untitled.jpg"
        try:
            raw = await upload.read()
            item = ingest_image_bytes(raw, fname, is_sample=False, run_clustering=False)
            uploaded.append(item)
        except ValueError as exc:
            errors.append({"filename": fname, "error": str(exc)})
        except Exception as exc:
            errors.append({"filename": fname, "error": f"Processing failed: {exc}"})

    if uploaded:
        vector_index.rebuild_from_db()
        settings = get_settings()
        dup_summary = run_duplicate_detection_pipeline(
            phash_threshold=int(settings["phash_threshold"]),
            orb_min_inliers=int(settings["orb_min_inliers"]),
            clip_dup_threshold=float(settings["clip_dup_threshold"]),
        )
    else:
        dup_summary = None

    if not uploaded and errors:
        raise HTTPException(status_code=400, detail=errors[0]["error"])

    return {
        "uploaded_count": len(uploaded),
        "error_count": len(errors),
        "uploaded": uploaded,
        "errors": errors,
        "duplicate_analysis": dup_summary,
    }
