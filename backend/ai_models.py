import logging
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np
from PIL import Image

from backend.config import BLIP_MODEL_ID, CLIP_EMBEDDING_DIM, CLIP_MODEL_ID

logger = logging.getLogger("smart_gallery.ai")

SCENE_PROMPTS = [
    "a bicycle parked near the beach and ocean",
    "people standing near a modern building",
    "a dog playing on green grass in a garden",
    "a red car parked on an asphalt road",
    "people celebrating a birthday party with cake and balloons",
    "colorful flowers blooming in a garden",
    "a sunset over mountains and a lake",
    "a city street with architecture and vehicles",
    "a close-up portrait of a person",
    "a plate of food on a table",
    "a cat resting indoors",
    "a scenic forest trail with tall trees",
    "a document or sign with readable text",
    "a sandy beach with blue waves",
]

OBJECT_LABELS = [
    "bicycle",
    "beach",
    "ocean",
    "people",
    "building",
    "dog",
    "garden",
    "grass",
    "red car",
    "car",
    "road",
    "birthday cake",
    "balloons",
    "party",
    "flowers",
    "rose",
    "sunflower",
    "mountains",
    "sunset",
    "sky",
    "trees",
    "cat",
    "architecture",
    "street",
    "water",
]


class AIModelManager:
    """Manages CLIP, BLIP, and transparent local fallbacks."""

    def __init__(self) -> None:
        self.clip_model = None
        self.clip_processor = None
        self.clip_available = False
        self.clip_status_detail = "Not initialized"
        self.clip_device = "cpu"

        self.blip_model = None
        self.blip_processor = None
        self.blip_available = False
        self.blip_status_detail = "Not loaded (using CLIP zero-shot / metadata fallback)"

        self.ocr_available = False
        self.ocr_status_detail = "Unavailable (pytesseract not installed; metadata fallback active)"

        self._scene_text_features: Optional[np.ndarray] = None
        self._object_text_features: Optional[np.ndarray] = None
        self._torch = None

    def initialize(self, allow_clip_download: bool = False, allow_blip_download: bool = False) -> None:
        self._init_clip(allow_download=allow_clip_download)
        self._init_blip(allow_download=allow_blip_download)
        self._check_ocr()

    @staticmethod
    def _has_local_hf_weights(model_id: str) -> bool:
        from pathlib import Path
        hub_dir = Path.home() / ".cache" / "huggingface" / "hub" / f"models--{model_id.replace('/', '--')}" / "snapshots"
        if not hub_dir.exists():
            return False
        for snap in hub_dir.iterdir():
            if any((snap / fname).exists() for fname in ("model.safetensors", "pytorch_model.bin")):
                return True
        return False

    @staticmethod
    def _hf_reachable() -> bool:
        import socket
        try:
            socket.create_connection(("huggingface.co", 443), timeout=2.0).close()
            return True
        except Exception:
            return False

    def _init_clip(self, allow_download: bool = False) -> None:
        try:
            has_local = self._has_local_hf_weights(CLIP_MODEL_ID)
            if not has_local and (not allow_download or not self._hf_reachable()):
                self.clip_available = False
                self.clip_status_detail = (
                    "Unavailable (local CLIP weights not cached — using pHash/ORB/CV metadata fallback; "
                    "trigger model download in Settings when online)"
                )
                logger.info("CLIP not cached locally; using transparent local fallback.")
                return

            import torch
            from transformers import CLIPModel, CLIPProcessor

            self._torch = torch
            self.clip_device = "cuda" if torch.cuda.is_available() else "cpu"

            if has_local:
                self.clip_processor = CLIPProcessor.from_pretrained(CLIP_MODEL_ID, local_files_only=True)
                self.clip_model = CLIPModel.from_pretrained(CLIP_MODEL_ID, local_files_only=True)
                cache_note = "local cache"
            else:
                self.clip_processor = CLIPProcessor.from_pretrained(CLIP_MODEL_ID)
                self.clip_model = CLIPModel.from_pretrained(CLIP_MODEL_ID)
                cache_note = "downloaded"

            self.clip_model.to(self.clip_device)
            self.clip_model.eval()
            self.clip_available = True
            self.clip_status_detail = f"Active ({CLIP_MODEL_ID}, {self.clip_device}, {cache_note})"

            self._scene_text_features = self._batch_encode_texts(SCENE_PROMPTS)
            self._object_text_features = self._batch_encode_texts(
                [f"a photo of {lbl}" for lbl in OBJECT_LABELS]
            )
            logger.info("CLIP loaded successfully: %s", self.clip_status_detail)
        except Exception as exc:
            self.clip_available = False
            self.clip_status_detail = f"Unavailable ({exc.__class__.__name__}: {exc}) — keyword/metadata fallback active"
            logger.warning("CLIP unavailable, using fallback: %s", exc)

    def _init_blip(self, allow_download: bool = False) -> None:
        try:
            has_local = self._has_local_hf_weights(BLIP_MODEL_ID)
            if not has_local and (not allow_download or not self._hf_reachable()):
                self.blip_available = False
                if self.clip_available:
                    self.blip_status_detail = (
                        "Not cached locally — using real CLIP zero-shot scene & object tagging fallback"
                    )
                else:
                    self.blip_status_detail = (
                        "Not cached locally — using filename/EXIF/color metadata fallback"
                    )
                return

            from transformers import BlipForConditionalGeneration, BlipProcessor

            if has_local:
                self.blip_processor = BlipProcessor.from_pretrained(BLIP_MODEL_ID, local_files_only=True)
                self.blip_model = BlipForConditionalGeneration.from_pretrained(
                    BLIP_MODEL_ID, local_files_only=True
                )
                cache_note = "local cache"
            else:
                self.blip_processor = BlipProcessor.from_pretrained(BLIP_MODEL_ID)
                self.blip_model = BlipForConditionalGeneration.from_pretrained(BLIP_MODEL_ID)
                cache_note = "downloaded"

            if self._torch is not None:
                device = "cuda" if self._torch.cuda.is_available() else "cpu"
                self.blip_model.to(device)
            self.blip_model.eval()
            self.blip_available = True
            self.blip_status_detail = f"Active ({BLIP_MODEL_ID}, {cache_note})"
        except Exception as exc:
            self.blip_available = False
            self.blip_status_detail = f"Unavailable ({exc.__class__.__name__}) — fallback captioning active"

    def _check_ocr(self) -> None:
        try:
            import pytesseract  # type: ignore

            pytesseract.get_tesseract_version()
            self.ocr_available = True
            self.ocr_status_detail = "Active (Tesseract OCR)"
        except Exception:
            self.ocr_available = False
            self.ocr_status_detail = "Unavailable (Tesseract binary/pytesseract not present; OCR skipped)"

    def _batch_encode_texts(self, texts: List[str]) -> Optional[np.ndarray]:
        if not self.clip_available or self.clip_model is None or self.clip_processor is None:
            return None
        torch = self._torch
        inputs = self.clip_processor(text=texts, return_tensors="pt", padding=True, truncation=True).to(
            self.clip_device
        )
        with torch.no_grad():
            text_outputs = self.clip_model.get_text_features(**inputs)
            if hasattr(text_outputs, "pooler_output"):
                text_outputs = text_outputs.pooler_output
            feats = text_outputs / text_outputs.norm(p=2, dim=-1, keepdim=True)
        return feats.cpu().numpy().astype(np.float32)

    def encode_image_clip(self, pil_img: Image.Image) -> Optional[np.ndarray]:
        if not self.clip_available or self.clip_model is None or self.clip_processor is None:
            return None
        torch = self._torch
        rgb = pil_img.convert("RGB")
        inputs = self.clip_processor(images=rgb, return_tensors="pt").to(self.clip_device)
        with torch.no_grad():
            img_outputs = self.clip_model.get_image_features(**inputs)
            if hasattr(img_outputs, "pooler_output"):
                img_outputs = img_outputs.pooler_output
            feats = img_outputs / img_outputs.norm(p=2, dim=-1, keepdim=True)
        vec = feats.cpu().numpy().astype(np.float32).reshape(-1)
        if vec.shape[0] != CLIP_EMBEDDING_DIM:
            return None
        return vec

    def encode_text_clip(self, query: str) -> Optional[np.ndarray]:
        if not query.strip():
            return None
        res = self._batch_encode_texts([query.strip()])
        if res is None:
            return None
        return res[0]

    def generate_caption_and_objects(
        self, pil_img: Image.Image, bgr_img: np.ndarray, filename: str, clip_vec: Optional[np.ndarray]
    ) -> Tuple[str, str, List[Dict[str, Any]], str]:
        """
        Returns (caption, caption_source, detected_objects, ocr_text).
        Honest attribution:
        - If BLIP is loaded, uses BLIP captioning ('blip').
        - Else if CLIP is loaded, uses real CLIP zero-shot scene & object matching ('clip_zero_shot').
        - Else uses color/aspect/filename heuristic ('metadata_fallback').
        """
        detected_objects: List[Dict[str, Any]] = []
        ocr_text = ""

        # Optional OCR if tesseract is installed
        if self.ocr_available:
            try:
                import pytesseract  # type: ignore

                ocr_text = pytesseract.image_to_string(pil_img.convert("RGB")).strip()[:300]
            except Exception:
                ocr_text = ""

        # CLIP zero-shot object labels (runs whenever CLIP is active)
        best_scene = None
        best_scene_score = 0.0
        if self.clip_available and clip_vec is not None and self._object_text_features is not None:
            obj_sims = self._object_text_features @ clip_vec
            top_indices = np.argsort(-obj_sims)[:5]
            for idx in top_indices:
                score = float(obj_sims[idx])
                if score >= 0.21:
                    detected_objects.append(
                        {"label": OBJECT_LABELS[int(idx)], "confidence": round(min(0.99, score * 3.0), 3)}
                    )

        if self.clip_available and clip_vec is not None and self._scene_text_features is not None:
            scene_sims = self._scene_text_features @ clip_vec
            best_idx = int(np.argmax(scene_sims))
            best_scene_score = float(scene_sims[best_idx])
            best_scene = SCENE_PROMPTS[best_idx]

        # 1. Real BLIP captioning if available
        if self.blip_available and self.blip_model is not None and self.blip_processor is not None:
            try:
                torch = self._torch
                rgb = pil_img.convert("RGB")
                inputs = self.blip_processor(images=rgb, return_tensors="pt")
                if torch is not None:
                    device = "cuda" if torch.cuda.is_available() else "cpu"
                    inputs = {k: v.to(device) for k, v in inputs.items()}
                with torch.no_grad():
                    out = self.blip_model.generate(**inputs, max_new_tokens=30)
                caption = self.blip_processor.decode(out[0], skip_special_tokens=True).strip()
                if caption:
                    return caption.capitalize(), "blip", detected_objects, ocr_text
            except Exception as exc:
                logger.warning("BLIP caption generation failed, falling back: %s", exc)

        # 2. CLIP Zero-Shot caption fallback (honestly labeled 'clip_zero_shot')
        if self.clip_available and best_scene is not None and best_scene_score >= 0.20:
            obj_names = [o["label"] for o in detected_objects[:3]]
            if obj_names:
                caption = f"{best_scene.capitalize()} (CLIP tags: {', '.join(obj_names)})"
            else:
                caption = best_scene.capitalize()
            return caption, "clip_zero_shot", detected_objects, ocr_text

        # 3. Deterministic OpenCV color, luminance & metadata fallback (honestly labeled 'metadata_fallback')
        hsv = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2HSV)
        mean_v = float(np.mean(hsv[:, :, 2]))
        tone = "bright" if mean_v > 165 else ("dark" if mean_v < 85 else "balanced-light")

        h_chan = hsv[:, :, 0]
        s_chan = hsv[:, :, 1]
        color_mask = s_chan > 45
        color_tags: List[str] = []
        if np.any(color_mask):
            active_h = h_chan[color_mask]
            if float(np.mean((active_h < 12) | (active_h > 165))) > 0.18:
                color_tags.append("red")
            if float(np.mean((active_h >= 12) & (active_h <= 34))) > 0.18:
                color_tags.append("yellow/orange")
            if float(np.mean((active_h >= 35) & (active_h <= 85))) > 0.18:
                color_tags.append("green")
            if float(np.mean((active_h >= 86) & (active_h <= 130))) > 0.18:
                color_tags.append("blue")
        palette_str = ", ".join(color_tags) if color_tags else "neutral"
        clean_name = filename.rsplit(".", 1)[0].replace("_", " ").replace("-", " ")
        caption = f"Visual photograph ({tone}, {palette_str} tones) — {clean_name}"
        return caption, "metadata_fallback", detected_objects, ocr_text

    @staticmethod
    def compute_color_histogram(bgr_img: np.ndarray) -> np.ndarray:
        hsv = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2HSV)
        hist = cv2.calcHist([hsv], [0, 1, 2], None, [8, 8, 4], [0, 180, 0, 256, 0, 256]).flatten()
        norm = np.linalg.norm(hist)
        if norm > 0:
            hist = hist / norm
        return hist.astype(np.float32)

    def get_status(self, faiss_available: bool, faiss_count: int) -> Dict[str, Any]:
        return {
            "clip": {
                "available": self.clip_available,
                "model_id": CLIP_MODEL_ID,
                "detail": self.clip_status_detail,
            },
            "faiss": {
                "available": faiss_available,
                "indexed_vectors": faiss_count,
                "detail": f"Active (FAISS IndexFlatIP, {faiss_count} vectors)"
                if faiss_available
                else "Unavailable (linear numpy fallback)",
            },
            "blip": {
                "available": self.blip_available,
                "model_id": BLIP_MODEL_ID,
                "detail": self.blip_status_detail,
            },
            "ocr": {
                "available": self.ocr_available,
                "detail": self.ocr_status_detail,
            },
            "computer_vision": {
                "phash": "Active (64-bit DCT Perceptual Hash + multi-orientation candidate check)",
                "orb": "Active (OpenCV ORB 1500 keypoints + Lowe ratio test)",
                "ransac": "Active (OpenCV RANSAC Homography geometric verification)",
                "quality": "Active (Laplacian sharpness, Tenengrad, Shannon entropy, exposure & resolution)",
            },
        }


ai_manager = AIModelManager()
