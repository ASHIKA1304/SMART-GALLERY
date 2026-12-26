from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
UPLOAD_DIR = DATA_DIR / "uploads"
THUMB_DIR = DATA_DIR / "thumbnails"
SAMPLE_ASSETS_DIR = DATA_DIR / "sample_cache"
DB_PATH = DATA_DIR / "smart_gallery.db"
FAISS_INDEX_PATH = DATA_DIR / "clip.index"

ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tiff", ".tif"}
MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024  # 25 MB
THUMBNAIL_SIZE = (480, 480)

CLIP_MODEL_ID = "openai/clip-vit-base-patch32"
BLIP_MODEL_ID = "Salesforce/blip-image-captioning-base"
CLIP_EMBEDDING_DIM = 512

DEFAULT_SETTINGS = {
    "phash_threshold": 22,
    "orb_min_inliers": 12,
    "clip_dup_threshold": 0.86,
    "semantic_min_score": 0.19,
    "suppress_duplicates_in_search": True,
    "enable_blip_download": False,
}


def ensure_directories() -> None:
    """Create persistent storage directories if they do not exist."""
    for directory in (DATA_DIR, UPLOAD_DIR, THUMB_DIR, SAMPLE_ASSETS_DIR):
        directory.mkdir(parents=True, exist_ok=True)
