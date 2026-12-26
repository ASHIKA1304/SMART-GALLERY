import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Dict, Generator, List, Optional

from backend.config import DB_PATH, DEFAULT_SETTINGS, ensure_directories


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def init_db() -> None:
    """Initialize SQLite schema and default settings."""
    ensure_directories()
    with get_db() as conn:
        conn.executescript(
            """
            PRAGMA journal_mode=WAL;
            PRAGMA foreign_keys=ON;

            CREATE TABLE IF NOT EXISTS images (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                filename TEXT NOT NULL,
                stored_filename TEXT NOT NULL UNIQUE,
                file_path TEXT NOT NULL,
                thumbnail_path TEXT,
                file_size INTEGER NOT NULL,
                width INTEGER NOT NULL,
                height INTEGER NOT NULL,
                format TEXT NOT NULL,
                sha256 TEXT NOT NULL,
                phash TEXT NOT NULL,
                phash_rot90 TEXT,
                phash_rot180 TEXT,
                phash_rot270 TEXT,
                phash_center TEXT,
                dhash TEXT NOT NULL,
                clip_embedding BLOB,
                color_hist BLOB,
                caption TEXT,
                caption_source TEXT NOT NULL DEFAULT 'metadata_fallback',
                detected_objects TEXT NOT NULL DEFAULT '[]',
                ocr_text TEXT NOT NULL DEFAULT '',
                metadata_json TEXT NOT NULL DEFAULT '{}',
                sharpness_score REAL NOT NULL DEFAULT 0.0,
                clarity_score REAL NOT NULL DEFAULT 0.0,
                resolution_score REAL NOT NULL DEFAULT 0.0,
                visual_quality_score REAL NOT NULL DEFAULT 0.0,
                quality_score REAL NOT NULL DEFAULT 0.0,
                quality_metrics_json TEXT NOT NULL DEFAULT '{}',
                is_sample INTEGER NOT NULL DEFAULT 0,
                uploaded_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS duplicate_pairs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                image_id_1 INTEGER NOT NULL,
                image_id_2 INTEGER NOT NULL,
                cluster_id INTEGER,
                similarity_score REAL NOT NULL,
                phash_distance INTEGER NOT NULL,
                orb_matches INTEGER NOT NULL,
                ransac_inliers INTEGER NOT NULL,
                inlier_ratio REAL NOT NULL,
                clip_similarity REAL,
                detection_method TEXT NOT NULL,
                duplicate_category TEXT NOT NULL,
                details_json TEXT NOT NULL DEFAULT '{}',
                FOREIGN KEY(image_id_1) REFERENCES images(id) ON DELETE CASCADE,
                FOREIGN KEY(image_id_2) REFERENCES images(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS clusters (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                representative_image_id INTEGER NOT NULL,
                member_count INTEGER NOT NULL,
                primary_category TEXT NOT NULL,
                avg_similarity REAL NOT NULL,
                recommendation_reason TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY(representative_image_id) REFERENCES images(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS cluster_members (
                cluster_id INTEGER NOT NULL,
                image_id INTEGER NOT NULL,
                is_recommended INTEGER NOT NULL DEFAULT 0,
                quality_rank INTEGER NOT NULL,
                review_status TEXT NOT NULL DEFAULT 'review_redundant',
                PRIMARY KEY (cluster_id, image_id),
                FOREIGN KEY(cluster_id) REFERENCES clusters(id) ON DELETE CASCADE,
                FOREIGN KEY(image_id) REFERENCES images(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            """
        )
        for key, value in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                (key, json.dumps(value)),
            )


@contextmanager
def get_db() -> Generator[sqlite3.Connection, None, None]:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_settings() -> Dict[str, Any]:
    with get_db() as conn:
        rows = conn.execute("SELECT key, value FROM settings").fetchall()
    result = dict(DEFAULT_SETTINGS)
    for row in rows:
        try:
            result[row["key"]] = json.loads(row["value"])
        except Exception:
            result[row["key"]] = row["value"]
    return result


def update_settings(updates: Dict[str, Any]) -> Dict[str, Any]:
    with get_db() as conn:
        for key, value in updates.items():
            if key in DEFAULT_SETTINGS:
                conn.execute(
                    "INSERT INTO settings (key, value) VALUES (?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (key, json.dumps(value)),
                )
    return get_settings()


def serialize_image_row(row: sqlite3.Row, cluster_map: Optional[Dict[int, Dict[str, Any]]] = None) -> Dict[str, Any]:
    image_id = row["id"]
    cluster_info = (cluster_map or {}).get(image_id)
    return {
        "id": image_id,
        "filename": row["filename"],
        "stored_filename": row["stored_filename"],
        "url": f"/media/uploads/{row['stored_filename']}",
        "thumbnail_url": f"/media/thumbnails/{row['stored_filename']}.jpg"
        if row["thumbnail_path"]
        else f"/media/uploads/{row['stored_filename']}",
        "file_size": row["file_size"],
        "width": row["width"],
        "height": row["height"],
        "format": row["format"],
        "sha256": row["sha256"],
        "phash": row["phash"],
        "dhash": row["dhash"],
        "has_clip_embedding": row["clip_embedding"] is not None,
        "caption": row["caption"] or "",
        "caption_source": row["caption_source"],
        "detected_objects": json.loads(row["detected_objects"] or "[]"),
        "ocr_text": row["ocr_text"] or "",
        "metadata": json.loads(row["metadata_json"] or "{}"),
        "sharpness_score": round(float(row["sharpness_score"]), 2),
        "clarity_score": round(float(row["clarity_score"]), 2),
        "resolution_score": round(float(row["resolution_score"]), 2),
        "visual_quality_score": round(float(row["visual_quality_score"]), 2),
        "quality_score": round(float(row["quality_score"]), 2),
        "quality_metrics": json.loads(row["quality_metrics_json"] or "{}"),
        "is_sample": bool(row["is_sample"]),
        "uploaded_at": row["uploaded_at"],
        "cluster_id": cluster_info["cluster_id"] if cluster_info else None,
        "is_recommended": cluster_info["is_recommended"] if cluster_info else False,
        "quality_rank": cluster_info["quality_rank"] if cluster_info else None,
        "review_status": cluster_info["review_status"] if cluster_info else "unique",
        "cluster_size": cluster_info["member_count"] if cluster_info else 1,
    }


def get_image_cluster_map(conn: sqlite3.Connection) -> Dict[int, Dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT cm.image_id, cm.cluster_id, cm.is_recommended, cm.quality_rank, cm.review_status, c.member_count
        FROM cluster_members cm
        JOIN clusters c ON c.id = cm.cluster_id
        """
    ).fetchall()
    return {
        row["image_id"]: {
            "cluster_id": row["cluster_id"],
            "is_recommended": bool(row["is_recommended"]),
            "quality_rank": row["quality_rank"],
            "review_status": row["review_status"],
            "member_count": row["member_count"],
        }
        for row in rows
    }


def fetch_all_images() -> List[Dict[str, Any]]:
    with get_db() as conn:
        cluster_map = get_image_cluster_map(conn)
        rows = conn.execute("SELECT * FROM images ORDER BY id DESC").fetchall()
        return [serialize_image_row(r, cluster_map) for r in rows]


def fetch_image_by_id(image_id: int) -> Optional[Dict[str, Any]]:
    with get_db() as conn:
        cluster_map = get_image_cluster_map(conn)
        row = conn.execute("SELECT * FROM images WHERE id = ?", (image_id,)).fetchone()
        return serialize_image_row(row, cluster_map) if row else None
