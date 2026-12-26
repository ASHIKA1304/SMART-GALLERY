# SMART GALLERY AI

Full-stack interactive prototype implementing the IEEE research paper:
**"SMART GALLERY FRAMEWORK FOR SEMANTIC SEARCH, NEAR-DUPLICATE DETECTION AND INTELLIGENT MEDIA RECOMMENDATION"**

## Architecture

- **Frontend (`frontend/`)**: React 18, Vite, Tailwind CSS, Lucide React
- **Backend (`backend/`)**: FastAPI, SQLite (`data/smart_gallery.db`), Local Media Storage (`data/uploads/`, `data/thumbnails/`)
- **AI & Computer Vision Pipeline**:
  1. **Semantic Search**: `openai/clip-vit-base-patch32` + `FAISS IndexFlatIP` vector similarity + caption/object re-ranking + duplicate suppression
  2. **5-Stage Near-Duplicate Detection**:
     - Stage 1: 64-bit DCT Perceptual Hashing (`pHash` + multi-orientation/crop candidates)
     - Stage 2: OpenCV ORB local keypoint matching + Lowe's ratio test
     - Stage 3: RANSAC Homography geometric verification (rejects false positives sharing only similar colors/backgrounds)
     - Stage 4: CLIP visual embedding similarity verification
     - Stage 5: Connected-component clustering & transformation categorization (`Exact Duplicate`, `Resized`, `Cropped`, `Rotated`, `Compressed`, `Brightness/Contrast Adjusted`)
  3. **Intelligent Quality Recommendation**: Sharpness (Laplacian variance + Tenengrad), Clarity (RMS contrast + Shannon entropy), Resolution, and Exposure/Color balance — recommending the best copy per cluster without auto-deleting any photograph.

## Quick Start

### 1. Start Backend API (Port 8000)
```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

### 2. Start Frontend Dev Server (Port 5173)
```powershell
cd frontend
npm run dev
```

Open `http://localhost:5173` in your browser.
