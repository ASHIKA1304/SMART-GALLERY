import asyncio
import io

import httpx
import numpy as np
import pytest
from PIL import Image, ImageEnhance

from backend.main import app, lifespan


class ASGISyncClient:
    """In-process ASGI test client using httpx.ASGITransport (avoids Windows socketpair restrictions)."""

    def __init__(self, asgi_app):
        self._app = asgi_app
        self._loop = asyncio.new_event_loop()
        self._lifespan_cm = None
        self._client = None

    def __enter__(self):
        async def _startup():
            self._lifespan_cm = lifespan(self._app)
            await self._lifespan_cm.__aenter__()
            transport = httpx.ASGITransport(app=self._app)
            self._client = httpx.AsyncClient(transport=transport, base_url="http://testserver")

        self._loop.run_until_complete(_startup())
        return self

    def __exit__(self, exc_type, exc, tb):
        async def _shutdown():
            if self._client is not None:
                await self._client.aclose()
            if self._lifespan_cm is not None:
                await self._lifespan_cm.__aexit__(exc_type, exc, tb)

        self._loop.run_until_complete(_shutdown())
        self._loop.close()

    def get(self, url: str, **kwargs):
        return self._loop.run_until_complete(self._client.get(url, **kwargs))

    def post(self, url: str, **kwargs):
        return self._loop.run_until_complete(self._client.post(url, **kwargs))

    def put(self, url: str, **kwargs):
        return self._loop.run_until_complete(self._client.put(url, **kwargs))

    def delete(self, url: str, **kwargs):
        return self._loop.run_until_complete(self._client.delete(url, **kwargs))


@pytest.fixture(scope="module")
def client():
    with ASGISyncClient(app) as c:
        yield c


def _make_textured_image_bytes(seed: int = 1, width: int = 640, height: int = 480, brightness: float = 1.0) -> bytes:
    rng = np.random.default_rng(seed)
    arr = np.zeros((height, width, 3), dtype=np.uint8)
    arr[:, :] = (40, 120, 60)
    for _ in range(90):
        x = int(rng.integers(20, width - 20))
        y = int(rng.integers(20, height - 20))
        r = int(rng.integers(8, 35))
        col = rng.integers(20, 250, size=3).tolist()
        arr[max(0, y - r) : min(height, y + r), max(0, x - r) : min(width, x + r)] = col
    img = Image.fromarray(arr, mode="RGB")
    if brightness != 1.0:
        img = ImageEnhance.Brightness(img).enhance(brightness)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=92)
    return buf.getvalue()


def test_health_and_stats(client: ASGISyncClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert "models" in body

    stats = client.get("/api/stats")
    assert stats.status_code == 200
    s = stats.json()
    assert s["total_images"] >= 12
    assert s["cluster_count"] >= 4
    assert s["duplicate_images"] >= 5
    assert s["unique_photographs"] == s["total_images"] - s["duplicate_images"]


def test_semantic_search_examples(client: ASGISyncClient):
    queries = [
        "A bicycle near the beach",
        "People standing near a building",
        "A dog playing in the garden",
        "Red car parked on the road",
        "People celebrating a birthday",
        "Photographs containing flowers",
    ]
    for q in queries:
        res = client.post("/api/search", json={"query": q, "top_k": 5, "suppress_duplicates": True})
        assert res.status_code == 200
        data = res.json()
        assert len(data["results"]) >= 1, f"Expected results for '{q}'"

    # Unrelated query should return empty results cleanly
    empty_res = client.post("/api/search", json={"query": "quantum spaceship nebula", "top_k": 5})
    assert empty_res.status_code == 200
    assert len(empty_res.json()["results"]) == 0


def test_duplicate_clusters_and_recommendations(client: ASGISyncClient):
    dup_res = client.get("/api/duplicates")
    assert dup_res.status_code == 200
    dup = dup_res.json()
    assert dup["cluster_count"] >= 4

    categories = {c["primary_category"] for c in dup["clusters"]}
    print("Detected duplicate categories:", categories)
    assert dup["cluster_count"] == 5
    for expected in ("Cropped", "Rotated", "Compressed", "Brightness/Contrast Adjusted"):
        assert expected in categories, f"Missing expected duplicate category {expected} in {categories}"

    rec_res = client.get("/api/recommendations")
    assert rec_res.status_code == 200
    rec = rec_res.json()
    assert len(rec["cluster_recommendations"]) >= 4
    for cr in rec["cluster_recommendations"]:
        assert cr["best_image"]["quality_score"] >= max(o["quality_score"] for o in cr["other_versions"])


def test_upload_compare_and_delete_lifecycle(client: ASGISyncClient):
    bad_upload = client.post(
        "/api/images/upload",
        files=[("files", ("notes.txt", b"not an image", "text/plain"))],
    )
    assert bad_upload.status_code == 400

    img_a = _make_textured_image_bytes(seed=101)
    img_b = _make_textured_image_bytes(seed=202)
    with Image.open(io.BytesIO(img_a)) as im:
        small_a = im.resize((320, 240), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        small_a.save(buf, format="JPEG", quality=85)
        img_a_resized = buf.getvalue()

    up = client.post(
        "/api/images/upload",
        files=[
            ("files", ("test_scene_a.jpg", img_a, "image/jpeg")),
            ("files", ("test_scene_b.jpg", img_b, "image/jpeg")),
            ("files", ("test_scene_a_small.jpg", img_a_resized, "image/jpeg")),
        ],
    )
    assert up.status_code == 200
    up_data = up.json()
    assert up_data["uploaded_count"] == 3
    ids = [item["id"] for item in up_data["uploaded"]]
    id_a, id_b, id_a_small = ids

    cmp_res = client.post("/api/compare", json={"image_ids": [id_a, id_a_small]})
    assert cmp_res.status_code == 200
    cmp_data = cmp_res.json()
    assert cmp_data["recommended_image_id"] == id_a

    dup_data = client.get("/api/duplicates").json()
    cluster_for_a = None
    for c in dup_data["clusters"]:
        member_ids = {m["id"] for m in c["members"]}
        if id_a in member_ids:
            cluster_for_a = member_ids
            break
    assert cluster_for_a is not None
    assert id_a_small in cluster_for_a
    assert id_b not in cluster_for_a

    del_res = client.post("/api/images/bulk-delete", json={"image_ids": ids})
    assert del_res.status_code == 200
    assert del_res.json()["deleted_count"] == 3
