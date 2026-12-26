import math
from typing import Any, Dict, List

import cv2
import numpy as np
from PIL import ExifTags, Image


def _clamp(val: float, low: float = 0.0, high: float = 100.0) -> float:
    return max(low, min(high, float(val)))


def analyze_image_quality(bgr_img: np.ndarray, width: int, height: int, file_size: int) -> Dict[str, Any]:
    """
    Compute transparent, deterministic computer-vision quality metrics:
    - Sharpness: Laplacian variance + Tenengrad Sobel gradient energy
    - Clarity: RMS contrast + Shannon tonal entropy
    - Resolution: Megapixels + minimum edge dimension
    - Visual Quality: Exposure balance, clipping penalty, and color richness
    """
    if bgr_img is None or bgr_img.size == 0:
        raise ValueError("Invalid or empty image buffer for quality analysis.")

    gray = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2GRAY)
    # Resize a normalized copy only for scale-invariant sharpness/entropy comparison?
    # Keep native pixels for true sharpness (blurred/upscaled images have lower native edge energy)
    # while capping huge images at 1600px for bounded latency.
    h, w = gray.shape[:2]
    eval_gray = gray
    eval_bgr = bgr_img
    if max(h, w) > 1600:
        scale = 1600.0 / max(h, w)
        eval_gray = cv2.resize(gray, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
        eval_bgr = cv2.resize(bgr_img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)

    # 1. Sharpness: Laplacian variance + Tenengrad gradient energy
    lap = cv2.Laplacian(eval_gray, cv2.CV_64F)
    lap_var = float(lap.var())

    gx = cv2.Sobel(eval_gray, cv2.CV_64F, 1, 0, ksize=3)
    gy = cv2.Sobel(eval_gray, cv2.CV_64F, 0, 1, ksize=3)
    tenengrad = float(np.mean(gx * gx + gy * gy))

    lap_norm = 100.0 * (1.0 - math.exp(-lap_var / 260.0))
    ten_norm = 100.0 * (1.0 - math.exp(-tenengrad / 3200.0))
    sharpness_score = _clamp(0.60 * lap_norm + 0.40 * ten_norm)

    # 2. Clarity: RMS contrast + Shannon entropy
    mean_luma = float(np.mean(eval_gray))
    std_luma = float(np.std(eval_gray))
    contrast_norm = 100.0 * (1.0 - math.exp(-std_luma / 42.0))

    hist = cv2.calcHist([eval_gray], [0], None, [256], [0, 256]).flatten()
    hist_prob = hist / max(float(hist.sum()), 1.0)
    nonzero = hist_prob[hist_prob > 0]
    entropy = float(-np.sum(nonzero * np.log2(nonzero)))  # max 8.0 bits
    entropy_norm = _clamp((entropy / 7.5) * 100.0)

    clarity_score = _clamp(0.55 * contrast_norm + 0.45 * entropy_norm)

    # 3. Resolution score
    megapixels = (width * height) / 1_000_000.0
    min_dim = min(width, height)
    mp_component = 70.0 * (1.0 - math.exp(-megapixels / 0.85))
    dim_component = 30.0 * min(1.0, min_dim / 900.0)
    resolution_score = _clamp(mp_component + dim_component)

    # 4. Visual quality: exposure balance + non-clipped range + natural saturation
    # Ideal mean luminance ~125; penalize severe under/overexposure
    luma_deviation = abs(mean_luma - 125.0) / 125.0
    exposure_score = _clamp(100.0 * (1.0 - 0.75 * (luma_deviation ** 1.4)))

    clipped_pixels = float(np.mean((eval_gray <= 3) | (eval_gray >= 252)))
    clipping_penalty = clipped_pixels * 85.0

    hsv = cv2.cvtColor(eval_bgr, cv2.COLOR_BGR2HSV)
    mean_sat = float(np.mean(hsv[:, :, 1])) / 255.0
    # Moderate natural saturation (0.20 - 0.65) is balanced; extreme oversaturation (>0.85) or flat gray (<0.05) penalized
    if mean_sat < 0.25:
        sat_score = 55.0 + (mean_sat / 0.25) * 45.0
    elif mean_sat <= 0.70:
        sat_score = 100.0
    else:
        sat_score = max(55.0, 100.0 - (mean_sat - 0.70) * 120.0)

    visual_quality_score = _clamp(0.60 * exposure_score + 0.40 * sat_score - clipping_penalty)

    # Composite transparent quality score
    quality_score = _clamp(
        0.34 * sharpness_score
        + 0.24 * clarity_score
        + 0.26 * resolution_score
        + 0.16 * visual_quality_score
    )

    metrics = {
        "laplacian_variance": round(lap_var, 2),
        "tenengrad": round(tenengrad, 2),
        "mean_luminance": round(mean_luma, 2),
        "contrast_std": round(std_luma, 2),
        "shannon_entropy": round(entropy, 3),
        "clipped_ratio": round(clipped_pixels, 4),
        "mean_saturation": round(mean_sat, 3),
        "megapixels": round(megapixels, 3),
        "bytes_per_pixel": round(file_size / max(width * height, 1), 3),
    }

    return {
        "sharpness_score": round(sharpness_score, 2),
        "clarity_score": round(clarity_score, 2),
        "resolution_score": round(resolution_score, 2),
        "visual_quality_score": round(visual_quality_score, 2),
        "quality_score": round(quality_score, 2),
        "quality_metrics": metrics,
    }


def extract_image_metadata(pil_img: Image.Image, width: int, height: int, format_name: str) -> Dict[str, Any]:
    """Extract EXIF and structural image metadata safely."""
    exif_data: Dict[str, str] = {}
    try:
        raw_exif = pil_img.getexif()
        if raw_exif:
            for tag_id, value in raw_exif.items():
                tag_name = ExifTags.TAGS.get(tag_id, str(tag_id))
                if isinstance(value, (str, int, float)):
                    exif_data[str(tag_name)] = str(value)[:120]
    except Exception:
        pass

    aspect_ratio = round(width / max(height, 1), 3)
    orientation = "landscape" if width > height else ("portrait" if height > width else "square")

    return {
        "format": format_name,
        "mode": pil_img.mode,
        "aspect_ratio": aspect_ratio,
        "orientation": orientation,
        "megapixels": round((width * height) / 1_000_000.0, 3),
        "exif": exif_data,
    }


def build_recommendation_explanation(best: Dict[str, Any], others: List[Dict[str, Any]]) -> str:
    """Generate a transparent, data-backed explanation for why an image is recommended."""
    if not others:
        return (
            f"Retained as the highest-quality photograph (Quality {best['quality_score']:.1f}/100, "
            f"{best['width']}x{best['height']} px, Sharpness {best['sharpness_score']:.1f})."
        )

    reasons: List[str] = []
    best_px = best["width"] * best["height"]
    max_other_px = max(o["width"] * o["height"] for o in others)
    max_other_sharp = max(o["sharpness_score"] for o in others)
    max_other_clarity = max(o["clarity_score"] for o in others)
    max_other_visual = max(o["visual_quality_score"] for o in others)

    if best_px > max_other_px:
        ratio = best_px / max(max_other_px, 1)
        reasons.append(f"higher resolution ({best['width']}x{best['height']}, {ratio:.1f}x more pixels)")
    if best["sharpness_score"] > max_other_sharp + 1.5:
        reasons.append(f"superior sharpness ({best['sharpness_score']:.1f} vs {max_other_sharp:.1f})")
    if best["clarity_score"] > max_other_clarity + 1.5:
        reasons.append(f"better tonal clarity ({best['clarity_score']:.1f} vs {max_other_clarity:.1f})")
    if best["visual_quality_score"] > max_other_visual + 2.0:
        reasons.append(f"more balanced exposure/color ({best['visual_quality_score']:.1f} vs {max_other_visual:.1f})")
    if not reasons:
        if best["file_size"] >= max(o["file_size"] for o in others):
            reasons.append("lowest compression loss and highest overall composite quality")
        else:
            reasons.append(f"highest composite quality score ({best['quality_score']:.1f}/100)")

    return "Recommended to keep: " + ", ".join(reasons) + "."
