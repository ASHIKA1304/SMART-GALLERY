import json
import math
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np

from backend.config import CLIP_EMBEDDING_DIM
from backend.database import get_db, utc_now_iso
from backend.quality_analyzer import build_recommendation_explanation


def _compute_dct_phash(gray: np.ndarray) -> str:
    """Compute 64-bit DCT perceptual hash as 16-char hex string."""
    resized = cv2.resize(gray, (32, 32), interpolation=cv2.INTER_AREA).astype(np.float32)
    dct = cv2.dct(resized)
    dct_low = dct[:8, :8]
    # Exclude DC component [0,0] for brightness invariance
    ac_vals = dct_low.flatten()[1:]
    median = float(np.median(ac_vals))
    bits = (dct_low.flatten() > median).astype(np.uint8)
    val = 0
    for b in bits:
        val = (val << 1) | int(b)
    return f"{val:016x}"


def _compute_dhash(gray: np.ndarray) -> str:
    """Compute 64-bit difference hash as 16-char hex string."""
    resized = cv2.resize(gray, (9, 8), interpolation=cv2.INTER_AREA)
    diff = resized[:, 1:] > resized[:, :-1]
    val = 0
    for b in diff.flatten():
        val = (val << 1) | int(b)
    return f"{val:016x}"


def compute_image_hashes(bgr_img: np.ndarray) -> Dict[str, str]:
    """Compute primary pHash, rotated pHashes, center-crop pHash, and dHash."""
    gray = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2GRAY)
    h, w = gray.shape[:2]

    phash = _compute_dct_phash(gray)
    phash_rot90 = _compute_dct_phash(cv2.rotate(gray, cv2.ROTATE_90_CLOCKWISE))
    phash_rot180 = _compute_dct_phash(cv2.rotate(gray, cv2.ROTATE_180))
    phash_rot270 = _compute_dct_phash(cv2.rotate(gray, cv2.ROTATE_90_COUNTERCLOCKWISE))

    # 70% center crop hash improves candidate recall for cropped variants
    cy1, cy2 = int(h * 0.15), int(h * 0.85)
    cx1, cx2 = int(w * 0.15), int(w * 0.85)
    center = gray[max(0, cy1) : max(cy1 + 1, cy2), max(0, cx1) : max(cx1 + 1, cx2)]
    phash_center = _compute_dct_phash(center)

    dhash = _compute_dhash(gray)
    return {
        "phash": phash,
        "phash_rot90": phash_rot90,
        "phash_rot180": phash_rot180,
        "phash_rot270": phash_rot270,
        "phash_center": phash_center,
        "dhash": dhash,
    }


def hamming_distance_hex(h1: Optional[str], h2: Optional[str]) -> int:
    if not h1 or not h2:
        return 64
    try:
        return (int(h1, 16) ^ int(h2, 16)).bit_count()
    except ValueError:
        return 64


def min_perceptual_distance(row1: Any, row2: Any) -> Tuple[int, bool]:
    """
    Returns (min_hamming_distance, is_oriented_or_crop_match).
    Checks direct pHash, dHash, 90/180/270 rotations, and center crop against direct pHash.
    """
    direct_p = hamming_distance_hex(row1["phash"], row2["phash"])
    direct_d = hamming_distance_hex(row1["dhash"], row2["dhash"])
    best = min(direct_p, direct_d)
    oriented_match = False

    alt_hashes_1 = [row1["phash_rot90"], row1["phash_rot180"], row1["phash_rot270"], row1["phash_center"]]
    alt_hashes_2 = [row2["phash_rot90"], row2["phash_rot180"], row2["phash_rot270"], row2["phash_center"]]

    for ah in alt_hashes_1:
        d = hamming_distance_hex(ah, row2["phash"])
        if d < best:
            best = d
            oriented_match = True
    for ah in alt_hashes_2:
        d = hamming_distance_hex(row1["phash"], ah)
        if d < best:
            best = d
            oriented_match = True

    return best, oriented_match


def _extract_orb_features(file_path: str) -> Tuple[Optional[List[cv2.KeyPoint]], Optional[np.ndarray], Tuple[int, int], float, float]:
    """Load image, apply CLAHE for brightness/contrast invariance, and extract ORB features."""
    img = cv2.imread(file_path)
    if img is None:
        return None, None, (0, 0), 0.0, 0.0

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    mean_luma = float(np.mean(gray))
    std_luma = float(np.std(gray))

    h, w = gray.shape[:2]
    max_dim = max(h, w)
    # Normalize working size to [480..640] so heavily downscaled copies still match keypoints
    if max_dim > 640:
        scale = 640.0 / max_dim
        work = cv2.resize(gray, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    elif max_dim < 420:
        scale = 480.0 / max(max_dim, 1)
        work = cv2.resize(gray, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC)
    else:
        work = gray

    clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
    norm_gray = clahe.apply(work)

    orb = cv2.ORB_create(nfeatures=1500, scaleFactor=1.2, nlevels=8)
    keypoints, descriptors = orb.detectAndCompute(norm_gray, None)
    wh, ww = norm_gray.shape[:2]
    return keypoints, descriptors, (ww, wh), mean_luma, std_luma


def _verify_orb_homography(
    kp1: List[cv2.KeyPoint],
    desc1: np.ndarray,
    size1: Tuple[int, int],
    kp2: List[cv2.KeyPoint],
    desc2: np.ndarray,
    size2: Tuple[int, int],
) -> Dict[str, Any]:
    """Stage 2 (ORB Lowe-ratio matching) + Stage 3 (RANSAC Homography verification)."""
    if desc1 is None or desc2 is None or len(kp1) < 8 or len(kp2) < 8:
        return {
            "good_matches": 0,
            "inliers": 0,
            "inlier_ratio": 0.0,
            "valid_homography": False,
            "rotation_deg": 0.0,
            "scale_x": 1.0,
            "scale_y": 1.0,
        }

    bf = cv2.BFMatcher(cv2.NORM_HAMMING)
    raw_matches = bf.knnMatch(desc1, desc2, k=2)

    good = []
    for pair in raw_matches:
        if len(pair) == 2:
            m, n = pair
            if m.distance < 0.75 * n.distance:
                good.append(m)

    if len(good) < 8:
        return {
            "good_matches": len(good),
            "inliers": 0,
            "inlier_ratio": 0.0,
            "valid_homography": False,
            "rotation_deg": 0.0,
            "scale_x": 1.0,
            "scale_y": 1.0,
        }

    src_pts = np.float32([kp1[m.queryIdx].pt for m in good]).reshape(-1, 1, 2)
    dst_pts = np.float32([kp2[m.trainIdx].pt for m in good]).reshape(-1, 1, 2)

    H, mask = cv2.findHomography(src_pts, dst_pts, cv2.RANSAC, 5.0)
    if H is None or mask is None:
        return {
            "good_matches": len(good),
            "inliers": 0,
            "inlier_ratio": 0.0,
            "valid_homography": False,
            "rotation_deg": 0.0,
            "scale_x": 1.0,
            "scale_y": 1.0,
        }

    inliers = int(mask.ravel().sum())
    inlier_ratio = inliers / max(len(good), 1)

    # Validate homography geometry (non-collapsed, bounded scale/perspective)
    det = float(np.linalg.det(H[:2, :2]))
    valid_det = 0.06 <= abs(det) <= 16.0

    # Check projected corners of img1 do not collapse
    w1, h1 = size1
    corners = np.float32([[0, 0], [w1, 0], [w1, h1], [0, h1]]).reshape(-1, 1, 2)
    try:
        proj = cv2.perspectiveTransform(corners, H).reshape(-1, 2)
        area = abs(cv2.contourArea(proj.astype(np.float32)))
        w2, h2 = size2
        ref_area = max(w2 * h2, 1)
        area_ratio = area / ref_area
        valid_area = 0.05 <= area_ratio <= 20.0
    except Exception:
        valid_area = False
        area_ratio = 1.0

    # Estimate rotation and anisotropic scale from top-left 2x2 affine part
    a, b = float(H[0, 0]), float(H[0, 1])
    c, d = float(H[1, 0]), float(H[1, 1])
    sx = math.hypot(a, c)
    sy = math.hypot(b, d)
    theta_deg = math.degrees(math.atan2(c, a))

    return {
        "good_matches": len(good),
        "inliers": inliers,
        "inlier_ratio": round(inlier_ratio, 3),
        "valid_homography": bool(valid_det and valid_area),
        "rotation_deg": round(theta_deg, 1),
        "scale_x": round(sx, 3),
        "scale_y": round(sy, 3),
        "area_ratio": round(area_ratio, 3),
    }


def _classify_duplicate_category(
    row1: Any,
    row2: Any,
    luma1: Tuple[float, float],
    luma2: Tuple[float, float],
    geom: Dict[str, Any],
) -> str:
    if row1["sha256"] == row2["sha256"]:
        return "Exact Duplicate"

    w1, h1 = int(row1["width"]), int(row1["height"])
    w2, h2 = int(row2["width"]), int(row2["height"])
    ar1 = w1 / max(h1, 1)
    ar2 = w2 / max(h2, 1)

    rot = abs(geom.get("rotation_deg", 0.0))
    # Detect non-trivial rotation (including 90/180/270 or tilted angles > 5 deg)
    if rot > 5.0:
        return "Rotated"

    # Detect cropping: aspect ratio mismatch OR homography area ratio substantially != 1 at work scale
    area_ratio = geom.get("area_ratio", 1.0)
    if abs(ar1 - ar2) > 0.08 or (w1 != w2 and h1 != h2 and (area_ratio < 0.78 or area_ratio > 1.28)):
        # Distinguish pure uniform resize from crop
        uniform_scale_w = w1 / max(w2, 1)
        uniform_scale_h = h1 / max(h2, 1)
        if abs(uniform_scale_w - uniform_scale_h) > 0.08 or area_ratio < 0.78 or area_ratio > 1.28:
            return "Cropped"

    # Detect resized image (same aspect ratio, different dimensions)
    if (w1, h1) != (w2, h2):
        return "Resized"

    # Detect brightness or contrast adjustment
    mean_diff = abs(luma1[0] - luma2[0])
    std_diff = abs(luma1[1] - luma2[1])
    if mean_diff > 14.0 or std_diff > 9.0:
        return "Brightness/Contrast Adjusted"

    # Detect compression / format re-encoding
    size1, size2 = int(row1["file_size"]), int(row2["file_size"])
    size_rel_diff = abs(size1 - size2) / max(size1, size2, 1)
    if size_rel_diff > 0.12 or row1["format"] != row2["format"]:
        return "Compressed"

    return "Near-Duplicate / Edited"


def run_duplicate_detection_pipeline(
    phash_threshold: int = 14,
    orb_min_inliers: int = 12,
    clip_dup_threshold: float = 0.86,
) -> Dict[str, Any]:
    """
    Execute the 5-stage near-duplicate detection and clustering pipeline across all gallery images:
    1. Perceptual Hashing (pHash + rotated/crop pHash + dHash) candidate generation
    2. Local Feature Matching (ORB + Lowe ratio test)
    3. Geometric Verification (RANSAC Homography)
    4. Learned Similarity Verification (CLIP cosine similarity when available)
    5. Duplicate Clustering + Quality-based Representative Recommendation
    """
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM images ORDER BY id ASC").fetchall()

        # Clear existing pairs & clusters before recomputing fresh consistent state
        conn.execute("DELETE FROM cluster_members")
        conn.execute("DELETE FROM clusters")
        conn.execute("DELETE FROM duplicate_pairs")

        n = len(rows)
        if n < 2:
            return {
                "total_images": n,
                "pairs_evaluated": 0,
                "candidate_pairs": 0,
                "confirmed_pairs": 0,
                "clusters_created": 0,
                "duplicate_images": 0,
            }

        # Decode CLIP embeddings once
        clip_vecs: Dict[int, Optional[np.ndarray]] = {}
        for r in rows:
            blob = r["clip_embedding"]
            if blob:
                vec = np.frombuffer(blob, dtype=np.float32)
                if vec.shape[0] == CLIP_EMBEDDING_DIM:
                    clip_vecs[int(r["id"])] = vec
                else:
                    clip_vecs[int(r["id"])] = None
            else:
                clip_vecs[int(r["id"])] = None

        orb_cache: Dict[int, Tuple[Any, Any, Tuple[int, int], float, float]] = {}

        def get_orb(r: Any) -> Tuple[Any, Any, Tuple[int, int], float, float]:
            iid = int(r["id"])
            if iid not in orb_cache:
                orb_cache[iid] = _extract_orb_features(r["file_path"])
            return orb_cache[iid]

        candidate_count = 0
        confirmed_pairs: List[Dict[str, Any]] = []

        # Union-Find for Stage 5 clustering
        parent = {int(r["id"]): int(r["id"]) for r in rows}

        def find(x: int) -> int:
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        def union(a: int, b: int) -> None:
            ra, rb = find(a), find(b)
            if ra != rb:
                parent[rb] = ra

        for i in range(n):
            r1 = rows[i]
            id1 = int(r1["id"])
            for j in range(i + 1, n):
                r2 = rows[j]
                id2 = int(r2["id"])

                # Exact byte-level match fast path
                if r1["sha256"] == r2["sha256"]:
                    candidate_count += 1
                    union(id1, id2)
                    v1, v2 = clip_vecs.get(id1), clip_vecs.get(id2)
                    clip_sim = float(np.dot(v1, v2)) if (v1 is not None and v2 is not None) else None
                    confirmed_pairs.append(
                        {
                            "image_id_1": id1,
                            "image_id_2": id2,
                            "similarity_score": 100.0,
                            "phash_distance": 0,
                            "orb_matches": 0,
                            "ransac_inliers": 0,
                            "inlier_ratio": 1.0,
                            "clip_similarity": round(clip_sim, 4) if clip_sim is not None else None,
                            "detection_method": "SHA-256 Exact Hash + pHash",
                            "duplicate_category": "Exact Duplicate",
                            "details": {"stage": "Exact Hash Match"},
                        }
                    )
                    continue

                # Stage 1: Perceptual Hashing + Stage 4 CLIP pre-check for heavy crops/rotations
                phash_dist, oriented_match = min_perceptual_distance(r1, r2)
                v1, v2 = clip_vecs.get(id1), clip_vecs.get(id2)
                clip_sim = float(np.dot(v1, v2)) if (v1 is not None and v2 is not None) else None

                is_candidate = (phash_dist <= phash_threshold) or (
                    clip_sim is not None and clip_sim >= clip_dup_threshold
                )
                if not is_candidate:
                    continue

                candidate_count += 1

                # Stage 2 & Stage 3: ORB Local Feature Matching + RANSAC Homography Verification
                kp1, desc1, sz1, m1, s1 = get_orb(r1)
                kp2, desc2, sz2, m2, s2 = get_orb(r2)
                geom = _verify_orb_homography(kp1, desc1, sz1, kp2, desc2, sz2)

                inliers = geom["inliers"]
                inlier_ratio = geom["inlier_ratio"]
                valid_h = geom["valid_homography"]

                # Strict verification: MUST pass geometric spatial verification (prevents color/background false positives)
                confirmed = False
                if valid_h and inliers >= orb_min_inliers and inlier_ratio >= 0.25:
                    confirmed = True
                elif (
                    valid_h
                    and inliers >= max(8, orb_min_inliers - 4)
                    and inlier_ratio >= 0.42
                    and (phash_dist <= 10 or (clip_sim is not None and clip_sim >= 0.88))
                ):
                    confirmed = True

                if not confirmed:
                    continue

                # Stage 4: Compute combined multi-signal similarity score (0..100%)
                phash_sim = max(0.0, (1.0 - phash_dist / 32.0) * 100.0)
                geom_sim = min(100.0, (inliers / 35.0) * 55.0 + inlier_ratio * 45.0)
                if clip_sim is not None:
                    clip_pct = max(0.0, min(100.0, clip_sim * 100.0))
                    similarity_score = 0.25 * phash_sim + 0.45 * geom_sim + 0.30 * clip_pct
                    method = "pHash + ORB + RANSAC + CLIP"
                else:
                    similarity_score = 0.35 * phash_sim + 0.65 * geom_sim
                    method = "pHash + ORB + RANSAC Homography"

                category = _classify_duplicate_category(r1, r2, (m1, s1), (m2, s2), geom)
                union(id1, id2)
                confirmed_pairs.append(
                    {
                        "image_id_1": id1,
                        "image_id_2": id2,
                        "similarity_score": round(min(99.9, similarity_score), 1),
                        "phash_distance": phash_dist,
                        "orb_matches": geom["good_matches"],
                        "ransac_inliers": inliers,
                        "inlier_ratio": inlier_ratio,
                        "clip_similarity": round(clip_sim, 4) if clip_sim is not None else None,
                        "detection_method": method,
                        "duplicate_category": category,
                        "details": {
                            "oriented_hash_match": oriented_match,
                            "rotation_deg": geom["rotation_deg"],
                            "area_ratio": geom.get("area_ratio", 1.0),
                        },
                    }
                )

        # Stage 5: Build connected-component clusters
        groups: Dict[int, List[Any]] = {}
        for r in rows:
            root = find(int(r["id"]))
            groups.setdefault(root, []).append(r)

        cluster_id_by_root: Dict[int, int] = {}
        duplicate_images_count = 0
        now_iso = utc_now_iso()

        for root, members in groups.items():
            if len(members) < 2:
                continue

            # Rank members by quality_score descending (resolution + sharpness + clarity + visual quality)
            members_sorted = sorted(
                members,
                key=lambda r: (float(r["quality_score"]), int(r["width"]) * int(r["height"]), int(r["file_size"])),
                reverse=True,
            )
            best_row = members_sorted[0]
            member_ids = {int(m["id"]) for m in members_sorted}

            cluster_pairs = [
                p for p in confirmed_pairs if p["image_id_1"] in member_ids and p["image_id_2"] in member_ids
            ]
            avg_sim = (
                sum(p["similarity_score"] for p in cluster_pairs) / len(cluster_pairs)
                if cluster_pairs
                else 95.0
            )
            categories = [p["duplicate_category"] for p in cluster_pairs]
            non_exact = [c for c in categories if c != "Exact Duplicate"]
            primary_cat = non_exact[0] if non_exact else (categories[0] if categories else "Near-Duplicate")

            best_dict = {
                "quality_score": float(best_row["quality_score"]),
                "sharpness_score": float(best_row["sharpness_score"]),
                "clarity_score": float(best_row["clarity_score"]),
                "visual_quality_score": float(best_row["visual_quality_score"]),
                "width": int(best_row["width"]),
                "height": int(best_row["height"]),
                "file_size": int(best_row["file_size"]),
            }
            others_dict = [
                {
                    "quality_score": float(o["quality_score"]),
                    "sharpness_score": float(o["sharpness_score"]),
                    "clarity_score": float(o["clarity_score"]),
                    "visual_quality_score": float(o["visual_quality_score"]),
                    "width": int(o["width"]),
                    "height": int(o["height"]),
                    "file_size": int(o["file_size"]),
                }
                for o in members_sorted[1:]
            ]
            reason = build_recommendation_explanation(best_dict, others_dict)

            cur = conn.execute(
                """
                INSERT INTO clusters (representative_image_id, member_count, primary_category, avg_similarity, recommendation_reason, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (int(best_row["id"]), len(members_sorted), primary_cat, round(avg_sim, 1), reason, now_iso),
            )
            cid = int(cur.lastrowid)
            cluster_id_by_root[root] = cid
            duplicate_images_count += len(members_sorted) - 1

            for rank_idx, m in enumerate(members_sorted, start=1):
                is_rec = 1 if rank_idx == 1 else 0
                status = "recommended_keep" if rank_idx == 1 else "review_redundant"
                conn.execute(
                    """
                    INSERT INTO cluster_members (cluster_id, image_id, is_recommended, quality_rank, review_status)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (cid, int(m["id"]), is_rec, rank_idx, status),
                )

        # Persist confirmed pairs linked to their cluster_id
        for p in confirmed_pairs:
            cid = cluster_id_by_root.get(find(p["image_id_1"]))
            conn.execute(
                """
                INSERT INTO duplicate_pairs (
                    image_id_1, image_id_2, cluster_id, similarity_score, phash_distance,
                    orb_matches, ransac_inliers, inlier_ratio, clip_similarity,
                    detection_method, duplicate_category, details_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    p["image_id_1"],
                    p["image_id_2"],
                    cid,
                    p["similarity_score"],
                    p["phash_distance"],
                    p["orb_matches"],
                    p["ransac_inliers"],
                    p["inlier_ratio"],
                    p["clip_similarity"],
                    p["detection_method"],
                    p["duplicate_category"],
                    json.dumps(p["details"]),
                ),
            )

    return {
        "total_images": n,
        "pairs_evaluated": (n * (n - 1)) // 2,
        "candidate_pairs": candidate_count,
        "confirmed_pairs": len(confirmed_pairs),
        "clusters_created": len(cluster_id_by_root),
        "duplicate_images": duplicate_images_count,
    }
