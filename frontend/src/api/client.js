const API_BASE = '/api';

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, options);
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const message = typeof data === 'object' && data?.detail ? data.detail : `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data;
}

export const api = {
  getHealth: () => request('/health'),
  getStats: () => request('/stats'),
  getImages: ({ search = '', sortBy = 'newest', filterStatus = 'all' } = {}) => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (sortBy) params.set('sort_by', sortBy);
    if (filterStatus) params.set('filter_status', filterStatus);
    return request(`/images?${params.toString()}`);
  },
  uploadImages: async (files) => {
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file);
    }
    return request('/images/upload', {
      method: 'POST',
      body: formData,
    });
  },
  deleteImage: (id) => request(`/images/${id}`, { method: 'DELETE' }),
  bulkDeleteImages: (imageIds) =>
    request('/images/bulk-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_ids: imageIds }),
    }),
  semanticSearch: ({ query, topK = 24, suppressDuplicates = true }) =>
    request('/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, top_k: topK, suppress_duplicates: suppressDuplicates }),
    }),
  getDuplicates: () => request('/duplicates'),
  rescanDuplicates: () => request('/duplicates/scan', { method: 'POST' }),
  updateClusterReview: (clusterId, imageId, reviewStatus) =>
    request(`/clusters/${clusterId}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_id: imageId, review_status: reviewStatus }),
    }),
  getRecommendations: () => request('/recommendations'),
  compareImages: (imageIds) =>
    request('/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_ids: imageIds }),
    }),
  getSettings: () => request('/settings'),
  updateSettings: (payload) =>
    request('/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  resetDemo: () => request('/demo/reset', { method: 'POST' }),
};

export function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDate(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}
