import json
import logging
import re
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

from backend.ai_models import ai_manager
from backend.config import CLIP_EMBEDDING_DIM, FAISS_INDEX_PATH
from backend.database import get_db, get_image_cluster_map, serialize_image_row

logger = logging.getLogger("smart_gallery.vector_index")

try:
    import faiss  # type: ignore

    FAISS_IMPORTED = True
except Exception as exc:
    faiss = None
    FAISS_IMPORTED = False
    logger.warning("FAISS import failed, using numpy fallback: %s", exc)


STOPWORDS = {
    "a",
    "an",
    "the",
    "in",
    "on",
    "at",
    "near",
    "with",
    "of",
    "and",
    "or",
    "to",
    "for",
    "photos",
    "photo",
    "photographs",
    "photograph",
    "picture",
    "pictures",
    "image",
    "images",
    "containing",
    "showing",
}


def _tokenize(text: str) -> List[str]:
    tokens = re.findall(r"[a-z0-9]+", text.lower())
    return [t for t in tokens if t not in STOPWORDS and len(t) > 1]


class SemanticVectorIndex:
    """FAISS-backed CLIP embedding index with transparent fallback search."""

    def __init__(self) -> None:
        self.index = None
        self.image_ids: List[int] = []
        self._matrix: Optional[np.ndarray] = None

    @property
    def faiss_available(self) -> bool:
        return FAISS_IMPORTED

    @property
    def vector_count(self) -> int:
        return len(self.image_ids)

    def rebuild_from_db(self) -> int:
        """Synchronize FAISS index with SQLite CLIP embeddings."""
        with get_db() as conn:
            rows = conn.execute(
                "SELECT id, clip_embedding FROM images WHERE clip_embedding IS NOT NULL ORDER BY id ASC"
            ).fetchall()

        ids: List[int] = []
        vectors: List[np.ndarray] = []
        for row in rows:
            blob = row["clip_embedding"]
            if not blob:
                continue
            vec = np.frombuffer(blob, dtype=np.float32)
            if vec.shape[0] != CLIP_EMBEDDING_DIM:
                continue
            norm = np.linalg.norm(vec)
            if norm > 0:
                vec = vec / norm
            ids.append(int(row["id"]))
            vectors.append(vec.astype(np.float32))

        self.image_ids = ids
        if vectors:
            mat = np.vstack(vectors).astype(np.float32)
            self._matrix = mat
            if FAISS_IMPORTED:
                idx = faiss.IndexFlatIP(CLIP_EMBEDDING_DIM)
                idx.add(mat)
                self.index = idx
                try:
                    faiss.write_index(idx, str(FAISS_INDEX_PATH))
                except Exception:
                    pass
            else:
                self.index = None
        else:
            self._matrix = None
            if FAISS_IMPORTED:
                self.index = faiss.IndexFlatIP(CLIP_EMBEDDING_DIM)
            else:
                self.index = None
        return len(self.image_ids)

    def search(
        self,
        query: str,
        top_k: int = 20,
        suppress_duplicates: bool = True,
        min_clip_score: float = 0.19,
    ) -> Dict[str, Any]:
        query_clean = query.strip()
        if not query_clean:
            return {
                "query": query,
                "search_mode": "empty_query",
                "clip_used": False,
                "faiss_used": False,
                "results": [],
                "total_candidates": 0,
            }

        with get_db() as conn:
            cluster_map = get_image_cluster_map(conn)
            rows = conn.execute("SELECT * FROM images ORDER BY id DESC").fetchall()

        if not rows:
            return {
                "query": query_clean,
                "search_mode": "empty_gallery",
                "clip_used": ai_manager.clip_available,
                "faiss_used": self.faiss_available,
                "results": [],
                "total_candidates": 0,
            }

        row_by_id = {int(r["id"]): r for r in rows}
        query_tokens = _tokenize(query_clean)

        # Primary path: CLIP + FAISS similarity search
        if ai_manager.clip_available and self.vector_count > 0:
            q_vec = ai_manager.encode_text_clip(query_clean)
            if q_vec is not None:
                return self._search_clip_faiss(
                    query_clean=query_clean,
                    query_tokens=query_tokens,
                    q_vec=q_vec,
                    row_by_id=row_by_id,
                    cluster_map=cluster_map,
                    top_k=top_k,
                    suppress_duplicates=suppress_duplicates,
                    min_clip_score=min_clip_score,
                )

        # Fallback path: Transparent metadata / caption / object keyword matching
        return self._search_fallback(
            query_clean=query_clean,
            query_tokens=query_tokens,
            rows=rows,
            cluster_map=cluster_map,
            top_k=top_k,
            suppress_duplicates=suppress_duplicates,
        )

    def _compute_text_overlap_score(self, query_tokens: List[str], row: Any) -> Tuple[float, List[str]]:
        if not query_tokens:
            return 0.0, []
        caption = (row["caption"] or "").lower()
        filename = (row["filename"] or "").lower()
        ocr = (row["ocr_text"] or "").lower()
        objs = [o.get("label", "").lower() for o in json.loads(row["detected_objects"] or "[]")]
        corpus = f"{caption} {' '.join(objs)} {filename} {ocr}"
        matched = [tok for tok in query_tokens if tok in corpus]
        ratio = len(set(matched)) / max(len(set(query_tokens)), 1)
        return ratio, sorted(set(matched))

    def _search_clip_faiss(
        self,
        query_clean: str,
        query_tokens: List[str],
        q_vec: np.ndarray,
        row_by_id: Dict[int, Any],
        cluster_map: Dict[int, Dict[str, Any]],
        top_k: int,
        suppress_duplicates: bool,
        min_clip_score: float,
    ) -> Dict[str, Any]:
        k = len(self.image_ids)
        if FAISS_IMPORTED and self.index is not None:
            scores, indices = self.index.search(q_vec.reshape(1, -1), k)
            raw_pairs = [
                (self.image_ids[int(idx)], float(score))
                for idx, score in zip(indices[0], scores[0])
                if int(idx) >= 0
            ]
            faiss_used = True
        elif self._matrix is not None:
            sims = self._matrix @ q_vec
            order = np.argsort(-sims)
            raw_pairs = [(self.image_ids[int(i)], float(sims[int(i)])) for i in order]
            faiss_used = False
        else:
            raw_pairs = []
            faiss_used = False

        scored_results: List[Dict[str, Any]] = []
        for img_id, clip_sim in raw_pairs:
            row = row_by_id.get(img_id)
            if row is None:
                continue

            text_ratio, matched_terms = self._compute_text_overlap_score(query_tokens, row)

            # Filter out irrelevant images using calibrated CLIP cosine threshold
            if clip_sim < min_clip_score and text_ratio < 0.5:
                continue

            # Map CLIP ViT-B/32 cosine similarity (~0.17..0.34) to intuitive 0..100 scale
            clip_pct = max(0.0, min(100.0, ((clip_sim - 0.16) / 0.17) * 100.0))
            text_pct = text_ratio * 100.0
            quality = float(row["quality_score"])

            combined_relevance = max(
                0.0,
                min(100.0, 0.78 * clip_pct + 0.14 * text_pct + 0.08 * quality),
            )

            item = serialize_image_row(row, cluster_map)
            item.update(
                {
                    "relevance_score": round(combined_relevance, 1),
                    "clip_similarity": round(clip_sim, 4),
                    "clip_match_percent": round(clip_pct, 1),
                    "text_rerank_percent": round(text_pct, 1),
                    "matched_terms": matched_terms,
                    "suppressed_count": 0,
                    "suppressed_image_ids": [],
                }
            )
            scored_results.append(item)

        scored_results.sort(
            key=lambda x: (x["relevance_score"], x["quality_score"]),
            reverse=True,
        )

        final_results = self._apply_duplicate_suppression(scored_results, suppress_duplicates)[:top_k]

        return {
            "query": query_clean,
            "search_mode": "CLIP + FAISS" if faiss_used else "CLIP + Numpy Fallback",
            "clip_used": True,
            "faiss_used": faiss_used,
            "results": final_results,
            "total_candidates": len(scored_results),
        }

    def _search_fallback(
        self,
        query_clean: str,
        query_tokens: List[str],
        rows: List[Any],
        cluster_map: Dict[int, Dict[str, Any]],
        top_k: int,
        suppress_duplicates: bool,
    ) -> Dict[str, Any]:
        scored_results: List[Dict[str, Any]] = []
        for row in rows:
            ratio, matched_terms = self._compute_text_overlap_score(query_tokens, row)
            if ratio <= 0.0:
                continue
            relevance = min(100.0, ratio * 85.0 + float(row["quality_score"]) * 0.15)
            item = serialize_image_row(row, cluster_map)
            item.update(
                {
                    "relevance_score": round(relevance, 1),
                    "clip_similarity": None,
                    "clip_match_percent": None,
                    "text_rerank_percent": round(ratio * 100.0, 1),
                    "matched_terms": matched_terms,
                    "suppressed_count": 0,
                    "suppressed_image_ids": [],
                }
            )
            scored_results.append(item)

        scored_results.sort(key=lambda x: (x["relevance_score"], x["quality_score"]), reverse=True)
        final_results = self._apply_duplicate_suppression(scored_results, suppress_duplicates)[:top_k]

        return {
            "query": query_clean,
            "search_mode": "Fallback Caption & Metadata Keyword Match (CLIP unavailable)",
            "clip_used": False,
            "faiss_used": False,
            "results": final_results,
            "total_candidates": len(scored_results),
        }

    @staticmethod
    def _apply_duplicate_suppression(
        scored_results: List[Dict[str, Any]], suppress_duplicates: bool
    ) -> List[Dict[str, Any]]:
        if not suppress_duplicates:
            return scored_results

        kept: List[Dict[str, Any]] = []
        cluster_buckets: Dict[int, List[Dict[str, Any]]] = {}
        cluster_first_idx: Dict[int, int] = {}

        for item in scored_results:
            cid = item.get("cluster_id")
            if cid is None:
                kept.append(item)
                continue
            if cid not in cluster_buckets:
                cluster_buckets[cid] = [item]
                cluster_first_idx[cid] = len(kept)
                kept.append(item)
            else:
                cluster_buckets[cid].append(item)

        # If cluster has a higher-quality recommended representative among matched items, prefer showing it
        for cid, bucket in cluster_buckets.items():
            if len(bucket) > 1:
                best_rep = max(bucket, key=lambda x: (1 if x.get("is_recommended") else 0, x["quality_score"]))
                best_rep = dict(best_rep)
                best_rep["relevance_score"] = max(b["relevance_score"] for b in bucket)
                best_rep["suppressed_count"] = len(bucket) - 1
                best_rep["suppressed_image_ids"] = [b["id"] for b in bucket if b["id"] != best_rep["id"]]
                kept[cluster_first_idx[cid]] = best_rep

        return kept


vector_index = SemanticVectorIndex()
