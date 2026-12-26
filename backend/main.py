import json
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.ai_models import ai_manager
from backend.config import THUMB_DIR, UPLOAD_DIR, ensure_directories
from backend.database import (
    fetch_all_images,
    fetch_image_by_id,
    get_db,
    get_image_cluster_map,
    get_settings,
    init_db,
    serialize_image_row,
    update_settings,
)
from backend.duplicate_detector import (
    _extract_orb_features,
    _verify_orb_homography,
    min_perceptual_distance,
    run_duplicate_detection_pipeline,
)
from backend.ingestion import handle_upload_files
from backend.sample_generator import seed_sample_gallery_if_empty
from backend.vector_index import vector_index

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("smart_gallery.api")


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_directories()
    init_db()
    settings = get_settings()
    ai_manager.initialize(allow_blip_download=bool(settings.get("enable_blip_download", False)))
    seed_sample_gallery_if_empty()
    vector_index.rebuild_from_db()
    with get_db() as conn:
        img_count = conn.execute("SELECT COUNT(*) FROM images").fetchone()[0]
        cluster_count = conn.execute("SELECT COUNT(*) FROM clusters").fetchone()[0]
    if img_count >= 2 and cluster_count == 0:
        run_duplicate_detection_pipeline(
            phash_threshold=int(settings["phash_threshold"]),
            orb_min_inliers=int(settings["orb_min_inliers"]),
            clip_dup_threshold=float(settings["clip_dup_threshold"]),
        )
    logger.info("Smart Gallery AI backend initialized (%d images indexed).", img_count)
    yield


app = FastAPI(
    title="SMART GALLERY AI API",
    description="Semantic Image Search, Multi-Stage Near-Duplicate Detection & Quality-Aware Media Recommendation",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ensure_directories()
app.mount("/media/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")
app.mount("/media/thumbnails", StaticFiles(directory=str(THUMB_DIR)), name="thumbnails")


class SearchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=300)
    top_k: int = Field(default=24, ge=1, le=100)
    suppress_duplicates: Optional[bool] = None


class BulkDeleteRequest(BaseModel):
    image_ids: List[int] = Field(..., min_length=1)


class CompareRequest(BaseModel):
    image_ids: List[int] = Field(..., min_length=2, max_length=6)


class SettingsUpdateRequest(BaseModel):
    phash_threshold: Optional[int] = Field(default=None, ge=2, le=30)
    orb_min_inliers: Optional[int] = Field(default=None, ge=5, le=60)
    clip_dup_threshold: Optional[float] = Field(default=None, ge=0.70, le=0.99)
    semantic_min_score: Optional[float] = Field(default=None, ge=0.10, le=0.35)
    suppress_duplicates_in_search: Optional[bool] = None
    enable_blip_download: Optional[bool] = None


class ClusterReviewRequest(BaseModel):
    image_id: int
    review_status: str = Field(..., pattern="^(recommended_keep|review_redundant|kept_by_user)$")


@app.get("/api/health")
def health_check() -> Dict[str, Any]:
    return {
        "status": "ok",
        "models": ai_manager.get_status(vector_index.faiss_available, vector_index.vector_count),
    }


@app.get("/api/stats")
def get_gallery_stats() -> Dict[str, Any]:
    images = fetch_all_images()
    with get_db() as conn:
        clusters = conn.execute("SELECT * FROM clusters ORDER BY id ASC").fetchall()
        pairs = conn.execute("SELECT duplicate_category FROM duplicate_pairs").fetchall()

    total_images = len(images)
    cluster_count = len(clusters)

    redundant_images = sum(1 for img in images if img["review_status"] == "review_redundant")
    unique_photographs = total_images - redundant_images
    cluster_recommended = len(clusters)
    standalone_high_quality = sum(
        1 for img in images if img["cluster_id"] is None and img["quality_score"] >= 65.0
    )
    recommended_photographs = cluster_recommended + standalone_high_quality

    total_storage = sum(img["file_size"] for img in images)
    reclaimable_storage = sum(
        img["file_size"] for img in images if img["review_status"] == "review_redundant"
    )
    avg_quality = round(sum(img["quality_score"] for img in images) / total_images, 1) if total_images else 0.0
    avg_sharpness = round(sum(img["sharpness_score"] for img in images) / total_images, 1) if total_images else 0.0

    cat_counts: Dict[str, int] = {}
    for p in pairs:
        cat = p["duplicate_category"]
        cat_counts[cat] = cat_counts.get(cat, 0) + 1

    quality_buckets = [
        {"label": "Excellent (80-100)", "count": sum(1 for i in images if i["quality_score"] >= 80)},
        {"label": "Good (65-79)", "count": sum(1 for i in images if 65 <= i["quality_score"] < 80)},
        {"label": "Fair (45-64)", "count": sum(1 for i in images if 45 <= i["quality_score"] < 65)},
        {"label": "Low (<45)", "count": sum(1 for i in images if i["quality_score"] < 45)},
    ]

    format_counts: Dict[str, int] = {}
    for img in images:
        fmt = img["format"]
        format_counts[fmt] = format_counts.get(fmt, 0) + 1

    return {
        "total_images": total_images,
        "duplicate_images": redundant_images,
        "unique_photographs": unique_photographs,
        "cluster_count": cluster_count,
        "recommended_photographs": recommended_photographs,
        "avg_quality_score": avg_quality,
        "avg_sharpness_score": avg_sharpness,
        "total_storage_bytes": total_storage,
        "reclaimable_storage_bytes": reclaimable_storage,
        "duplicate_categories": [{"category": k, "count": v} for k, v in cat_counts.items()],
        "quality_distribution": quality_buckets,
        "format_breakdown": [{"format": k, "count": v} for k, v in format_counts.items()],
        "recent_uploads": images[:6],
        "model_status": ai_manager.get_status(vector_index.faiss_available, vector_index.vector_count),
    }


@app.get("/api/images")
def list_images(
    search: str = Query(default=""),
    sort_by: str = Query(default="newest"),
    filter_status: str = Query(default="all"),
) -> Dict[str, Any]:
    images = fetch_all_images()

    if search.strip():
        q = search.strip().lower()
        images = [
            img
            for img in images
            if q in img["filename"].lower()
            or q in img["caption"].lower()
            or any(q in obj.get("label", "").lower() for obj in img["detected_objects"])
        ]

    if filter_status == "unique":
        images = [img for img in images if img["cluster_id"] is None]
    elif filter_status == "recommended":
        images = [img for img in images if img["is_recommended"]]
    elif filter_status == "redundant":
        images = [img for img in images if img["review_status"] == "review_redundant"]
    elif filter_status == "user":
        images = [img for img in images if not img["is_sample"]]
    elif filter_status == "sample":
        images = [img for img in images if img["is_sample"]]

    if sort_by == "oldest":
        images.sort(key=lambda x: x["id"])
    elif sort_by == "quality_desc":
        images.sort(key=lambda x: x["quality_score"], reverse=True)
    elif sort_by == "sharpness_desc":
        images.sort(key=lambda x: x["sharpness_score"], reverse=True)
    elif sort_by == "size_desc":
        images.sort(key=lambda x: x["file_size"], reverse=True)
    elif sort_by == "name_asc":
        images.sort(key=lambda x: x["filename"].lower())
    else:
        images.sort(key=lambda x: x["id"], reverse=True)

    return {"count": len(images), "images": images}


@app.get("/api/images/{image_id}")
def get_image_detail(image_id: int) -> Dict[str, Any]:
    img = fetch_image_by_id(image_id)
    if not img:
        raise HTTPException(status_code=404, detail="Image not found.")
    return img


@app.post("/api/images/upload")
async def upload_images(files: List[UploadFile] = File(...)) -> Dict[str, Any]:
    return await handle_upload_files(files)


def _delete_images_by_ids(image_ids: List[int]) -> int:
    with get_db() as conn:
        placeholders = ",".join("?" for _ in image_ids)
        rows = conn.execute(
            f"SELECT id, file_path, thumbnail_path FROM images WHERE id IN ({placeholders})",
            image_ids,
        ).fetchall()
        if not rows:
            return 0
        for row in rows:
            for p_str in (row["file_path"], row["thumbnail_path"]):
                if p_str:
                    p = Path(p_str)
                    if p.exists():
                        try:
                            p.unlink()
                        except Exception:
                            pass
        conn.execute(f"DELETE FROM images WHERE id IN ({placeholders})", image_ids)
        deleted_count = len(rows)

    vector_index.rebuild_from_db()
    settings = get_settings()
    run_duplicate_detection_pipeline(
        phash_threshold=int(settings["phash_threshold"]),
        orb_min_inliers=int(settings["orb_min_inliers"]),
        clip_dup_threshold=float(settings["clip_dup_threshold"]),
    )
    return deleted_count


@app.delete("/api/images/{image_id}")
def delete_image(image_id: int) -> Dict[str, Any]:
    deleted = _delete_images_by_ids([image_id])
    if deleted == 0:
        raise HTTPException(status_code=404, detail="Image not found.")
    return {"deleted": True, "image_id": image_id}


@app.post("/api/images/bulk-delete")
def bulk_delete_images(req: BulkDeleteRequest) -> Dict[str, Any]:
    deleted = _delete_images_by_ids(req.image_ids)
    if deleted == 0:
        raise HTTPException(status_code=404, detail="No matching images found to delete.")
    return {"deleted_count": deleted}


@app.post("/api/search")
def semantic_search(req: SearchRequest) -> Dict[str, Any]:
    settings = get_settings()
    suppress = (
        req.suppress_duplicates
        if req.suppress_duplicates is not None
        else bool(settings.get("suppress_duplicates_in_search", True))
    )
    return vector_index.search(
        query=req.query,
        top_k=req.top_k,
        suppress_duplicates=suppress,
        min_clip_score=float(settings.get("semantic_min_score", 0.19)),
    )


@app.get("/api/duplicates")
def get_duplicates() -> Dict[str, Any]:
    with get_db() as conn:
        cluster_map = get_image_cluster_map(conn)
        img_rows = conn.execute("SELECT * FROM images").fetchall()
        img_by_id = {int(r["id"]): serialize_image_row(r, cluster_map) for r in img_rows}

        cluster_rows = conn.execute("SELECT * FROM clusters ORDER BY id ASC").fetchall()
        member_rows = conn.execute(
            "SELECT * FROM cluster_members ORDER BY cluster_id ASC, quality_rank ASC"
        ).fetchall()
        pair_rows = conn.execute("SELECT * FROM duplicate_pairs ORDER BY similarity_score DESC").fetchall()

    members_by_cluster: Dict[int, List[Dict[str, Any]]] = {}
    for m in member_rows:
        cid = int(m["cluster_id"])
        img = img_by_id.get(int(m["image_id"]))
        if img:
            entry = dict(img)
            entry["is_recommended"] = bool(m["is_recommended"])
            entry["quality_rank"] = int(m["quality_rank"])
            entry["review_status"] = m["review_status"]
            members_by_cluster.setdefault(cid, []).append(entry)

    pairs_by_cluster: Dict[int, List[Dict[str, Any]]] = {}
    for p in pair_rows:
        cid = p["cluster_id"]
        if cid is None:
            continue
        i1 = img_by_id.get(int(p["image_id_1"]))
        i2 = img_by_id.get(int(p["image_id_2"]))
        if not i1 or not i2:
            continue
        pairs_by_cluster.setdefault(int(cid), []).append(
            {
                "id": int(p["id"]),
                "image_1": i1,
                "image_2": i2,
                "similarity_score": round(float(p["similarity_score"]), 1),
                "phash_distance": int(p["phash_distance"]),
                "orb_matches": int(p["orb_matches"]),
                "ransac_inliers": int(p["ransac_inliers"]),
                "inlier_ratio": round(float(p["inlier_ratio"]), 3),
                "clip_similarity": p["clip_similarity"],
                "detection_method": p["detection_method"],
                "duplicate_category": p["duplicate_category"],
                "details": json.loads(p["details_json"] or "{}"),
            }
        )

    clusters_out: List[Dict[str, Any]] = []
    for c in cluster_rows:
        cid = int(c["id"])
        members = members_by_cluster.get(cid, [])
        rep = img_by_id.get(int(c["representative_image_id"]))
        clusters_out.append(
            {
                "id": cid,
                "representative": rep,
                "member_count": int(c["member_count"]),
                "primary_category": c["primary_category"],
                "avg_similarity": round(float(c["avg_similarity"]), 1),
                "recommendation_reason": c["recommendation_reason"],
                "members": members,
                "pairs": pairs_by_cluster.get(cid, []),
            }
        )

    total_redundant = sum(max(0, c["member_count"] - 1) for c in clusters_out)
    return {
        "cluster_count": len(clusters_out),
        "total_redundant_images": total_redundant,
        "total_confirmed_pairs": len(pair_rows),
        "clusters": clusters_out,
    }


@app.post("/api/duplicates/scan")
def rescan_duplicates() -> Dict[str, Any]:
    settings = get_settings()
    result = run_duplicate_detection_pipeline(
        phash_threshold=int(settings["phash_threshold"]),
        orb_min_inliers=int(settings["orb_min_inliers"]),
        clip_dup_threshold=float(settings["clip_dup_threshold"]),
    )
    return result


@app.post("/api/clusters/{cluster_id}/review")
def update_cluster_member_review(cluster_id: int, req: ClusterReviewRequest) -> Dict[str, Any]:
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM cluster_members WHERE cluster_id = ? AND image_id = ?",
            (cluster_id, req.image_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Cluster member not found.")
        conn.execute(
            "UPDATE cluster_members SET review_status = ? WHERE cluster_id = ? AND image_id = ?",
            (req.review_status, cluster_id, req.image_id),
        )
    return {"updated": True, "cluster_id": cluster_id, "image_id": req.image_id, "review_status": req.review_status}


@app.get("/api/recommendations")
def get_recommendations() -> Dict[str, Any]:
    dup_data = get_duplicates()
    images = fetch_all_images()

    cluster_recommendations = []
    for cluster in dup_data["clusters"]:
        rep = cluster["representative"]
        if not rep:
            continue
        others = [m for m in cluster["members"] if m["id"] != rep["id"]]
        reclaimable = sum(o["file_size"] for o in others if o["review_status"] == "review_redundant")
        cluster_recommendations.append(
            {
                "cluster_id": cluster["id"],
                "primary_category": cluster["primary_category"],
                "avg_similarity": cluster["avg_similarity"],
                "best_image": rep,
                "other_versions": others,
                "explanation": cluster["recommendation_reason"],
                "reclaimable_bytes": reclaimable,
            }
        )

    top_quality = sorted(images, key=lambda x: x["quality_score"], reverse=True)[:8]
    low_quality_candidates = [img for img in images if img["quality_score"] < 55.0]
    low_quality_candidates.sort(key=lambda x: x["quality_score"])

    return {
        "cluster_recommendations": cluster_recommendations,
        "top_quality_photographs": top_quality,
        "low_quality_candidates": low_quality_candidates,
        "total_reclaimable_bytes": sum(c["reclaimable_bytes"] for c in cluster_recommendations),
    }


@app.post("/api/compare")
def compare_images(req: CompareRequest) -> Dict[str, Any]:
    unique_ids = list(dict.fromkeys(req.image_ids))
    if len(unique_ids) < 2:
        raise HTTPException(status_code=400, detail="Select at least 2 distinct images to compare.")

    with get_db() as conn:
        cluster_map = get_image_cluster_map(conn)
        placeholders = ",".join("?" for _ in unique_ids)
        rows = conn.execute(f"SELECT * FROM images WHERE id IN ({placeholders})", unique_ids).fetchall()

    row_map = {int(r["id"]): r for r in rows}
    ordered_rows = [row_map[iid] for iid in unique_ids if iid in row_map]
    if len(ordered_rows) < 2:
        raise HTTPException(status_code=404, detail="One or more selected images were not found.")

    serialized = [serialize_image_row(r, cluster_map) for r in ordered_rows]
    best = max(serialized, key=lambda x: (x["quality_score"], x["width"] * x["height"], x["sharpness_score"]))

    # Compute live pairwise similarity metrics (pHash, ORB+RANSAC, CLIP) between selected images
    pairwise: List[Dict[str, Any]] = []
    import numpy as np

    for i in range(len(ordered_rows)):
        for j in range(i + 1, len(ordered_rows)):
            r1, r2 = ordered_rows[i], ordered_rows[j]
            phash_dist, _ = min_perceptual_distance(r1, r2)
            kp1, desc1, sz1, _, _ = _extract_orb_features(r1["file_path"])
            kp2, desc2, sz2, _, _ = _extract_orb_features(r2["file_path"])
            geom = _verify_orb_homography(kp1, desc1, sz1, kp2, desc2, sz2)

            clip_sim = None
            if r1["clip_embedding"] and r2["clip_embedding"]:
                v1 = np.frombuffer(r1["clip_embedding"], dtype=np.float32)
                v2 = np.frombuffer(r2["clip_embedding"], dtype=np.float32)
                clip_sim = round(float(np.dot(v1, v2)), 4)

            if r1["sha256"] == r2["sha256"]:
                overall_sim = 100.0
            else:
                phash_sim = max(0.0, (1.0 - phash_dist / 32.0) * 100.0)
                geom_sim = min(100.0, (geom["inliers"] / 35.0) * 55.0 + geom["inlier_ratio"] * 45.0)
                if clip_sim is not None:
                    overall_sim = round(0.25 * phash_sim + 0.45 * geom_sim + 0.30 * (clip_sim * 100.0), 1)
                else:
                    overall_sim = round(0.35 * phash_sim + 0.65 * geom_sim, 1)

            pairwise.append(
                {
                    "image_id_1": int(r1["id"]),
                    "image_id_2": int(r2["id"]),
                    "filename_1": r1["filename"],
                    "filename_2": r2["filename"],
                    "similarity_score": overall_sim,
                    "phash_distance": phash_dist,
                    "orb_matches": geom["good_matches"],
                    "ransac_inliers": geom["inliers"],
                    "inlier_ratio": geom["inlier_ratio"],
                    "valid_homography": geom["valid_homography"],
                    "clip_similarity": clip_sim,
                }
            )

    return {
        "images": serialized,
        "recommended_image_id": best["id"],
        "recommendation_summary": (
            f"{best['filename']} leads with Quality Score {best['quality_score']}/100 "
            f"({best['width']}x{best['height']} px, Sharpness {best['sharpness_score']}/100)."
        ),
        "pairwise_comparisons": pairwise,
    }


@app.get("/api/settings")
def read_settings() -> Dict[str, Any]:
    return {
        "settings": get_settings(),
        "models": ai_manager.get_status(vector_index.faiss_available, vector_index.vector_count),
    }


@app.put("/api/settings")
def save_settings(req: SettingsUpdateRequest) -> Dict[str, Any]:
    updates = {k: v for k, v in req.model_dump().items() if v is not None}
    updated = update_settings(updates)
    if updates.get("enable_blip_download") and not ai_manager.blip_available:
        ai_manager._init_blip(allow_download=True)
    if any(k in updates for k in ("phash_threshold", "orb_min_inliers", "clip_dup_threshold")):
        run_duplicate_detection_pipeline(
            phash_threshold=int(updated["phash_threshold"]),
            orb_min_inliers=int(updated["orb_min_inliers"]),
            clip_dup_threshold=float(updated["clip_dup_threshold"]),
        )
    return {
        "settings": updated,
        "models": ai_manager.get_status(vector_index.faiss_available, vector_index.vector_count),
    }


@app.post("/api/demo/reset")
def reset_demo_gallery() -> Dict[str, Any]:
    with get_db() as conn:
        rows = conn.execute("SELECT file_path, thumbnail_path FROM images").fetchall()
        for r in rows:
            for p_str in (r["file_path"], r["thumbnail_path"]):
                if p_str and Path(p_str).exists():
                    try:
                        Path(p_str).unlink()
                    except Exception:
                        pass
        conn.execute("DELETE FROM cluster_members")
        conn.execute("DELETE FROM clusters")
        conn.execute("DELETE FROM duplicate_pairs")
        conn.execute("DELETE FROM images")

    seeded = seed_sample_gallery_if_empty()
    vector_index.rebuild_from_db()
    return {"reset": True, "seeded_count": seeded}
