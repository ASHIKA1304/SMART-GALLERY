import React, { useRef, useState } from 'react';
import {
  UploadCloud,
  Search,
  Trash2,
  CheckSquare,
  Square,
  Columns2,
  Eye,
  Sparkles,
  Filter,
  ArrowUpDown,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { api, formatBytes, formatDate } from '../api/client';
import ConfirmDeleteModal from '../components/ConfirmDeleteModal';

export default function MyGallery({
  images,
  loading,
  onRefresh,
  onSelectImage,
  selectedIds,
  onToggleSelect,
  onClearSelection,
  onSelectAll,
  onOpenCompare,
}) {
  const fileInputRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState(null);
  const [uploadError, setUploadError] = useState(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState('newest');
  const [filterStatus, setFilterStatus] = useState('all');

  const [deleteTarget, setDeleteTarget] = useState(null); // single image or 'bulk'
  const [deleting, setDeleting] = useState(false);

  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    setUploading(true);
    setUploadError(null);
    setUploadNotice(null);

    try {
      const res = await api.uploadImages(files);
      const errText =
        res.error_count > 0
          ? ` (${res.error_count} skipped: ${res.errors.map((e) => `${e.filename}: ${e.error}`).join('; ')})`
          : '';
      setUploadNotice(
        `Uploaded and indexed ${res.uploaded_count} photograph(s) with CLIP, pHash, ORB & quality analysis.${errText}`
      );
      await onRefresh();
    } catch (err) {
      setUploadError(err.message || 'Failed to upload image(s).');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer?.files?.length) {
      handleFiles(e.dataTransfer.files);
    }
  };

  const filteredImages = images
    .filter((img) => {
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const hit =
          img.filename.toLowerCase().includes(q) ||
          img.caption.toLowerCase().includes(q) ||
          img.detected_objects?.some((o) => o.label.toLowerCase().includes(q));
        if (!hit) return false;
      }
      if (filterStatus === 'unique') return img.cluster_id === null;
      if (filterStatus === 'recommended') return img.is_recommended;
      if (filterStatus === 'redundant') return img.review_status === 'review_redundant';
      if (filterStatus === 'user') return !img.is_sample;
      if (filterStatus === 'sample') return img.is_sample;
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'oldest') return a.id - b.id;
      if (sortBy === 'quality_desc') return b.quality_score - a.quality_score;
      if (sortBy === 'sharpness_desc') return b.sharpness_score - a.sharpness_score;
      if (sortBy === 'size_desc') return b.file_size - a.file_size;
      if (sortBy === 'name_asc') return a.filename.localeCompare(b.filename);
      return b.id - a.id;
    });

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget === 'bulk') {
        await api.bulkDeleteImages(selectedIds);
        onClearSelection();
      } else {
        await api.deleteImage(deleteTarget.id);
        if (selectedIds.includes(deleteTarget.id)) {
          onToggleSelect(deleteTarget.id);
        }
      }
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setUploadError(err.message || 'Delete failed.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Drag & Drop Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={`rounded-2xl border-2 border-dashed p-6 text-center transition-all ${
          dragActive
            ? 'border-brand-500 bg-brand-50/70'
            : 'border-slate-300 bg-white hover:border-brand-300'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".jpg,.jpeg,.png,.webp,.bmp,.tiff,.tif"
          className="hidden"
          onChange={(e) => handleFiles(e.target.files)}
        />
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
          <UploadCloud className="h-6 w-6" />
        </div>
        <h3 className="mt-3 text-base font-bold text-slate-900">
          {uploading ? 'Processing & Indexing Photographs...' : 'Upload Photographs to Smart Gallery'}
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          Drag and drop multiple images here, or browse files (JPG, PNG, WEBP, BMP, TIFF up to 25 MB).
          Automatically extracts CLIP embeddings, pHash, ORB keypoints, and quality metrics.
        </p>
        <div className="mt-4">
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="gradient-accent inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white shadow-glow transition hover:opacity-95 disabled:opacity-50"
          >
            <UploadCloud className="h-4 w-4" />
            {uploading ? 'Analyzing...' : 'Select Multiple Images'}
          </button>
        </div>

        {uploadNotice && (
          <div className="mt-4 flex items-center justify-center gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{uploadNotice}</span>
          </div>
        )}
        {uploadError && (
          <div className="mt-4 flex items-center justify-center gap-2 rounded-xl bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{uploadError}</span>
          </div>
        )}
      </div>

      {/* Filter, Search, Sort & Multi-Select Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter by filename or tag..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-800 outline-none focus:border-brand-500 focus:bg-white"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-slate-400" />
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-brand-500"
            >
              <option value="all">All Photos ({images.length})</option>
              <option value="unique">Unique Only</option>
              <option value="recommended">Cluster Recommended</option>
              <option value="redundant">Redundant Review</option>
              <option value="user">User Uploaded</option>
              <option value="sample">Demo Dataset</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <ArrowUpDown className="h-4 w-4 text-slate-400" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-brand-500"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
              <option value="quality_desc">Highest Quality</option>
              <option value="sharpness_desc">Sharpest First</option>
              <option value="size_desc">Largest File Size</option>
              <option value="name_asc">Filename (A-Z)</option>
            </select>
          </div>
        </div>

        {/* Multi-select Action Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() =>
              selectedIds.length === filteredImages.length && filteredImages.length > 0
                ? onClearSelection()
                : onSelectAll(filteredImages.map((i) => i.id))
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {selectedIds.length > 0 && selectedIds.length === filteredImages.length ? (
              <CheckSquare className="h-3.5 w-3.5 text-brand-600" />
            ) : (
              <Square className="h-3.5 w-3.5 text-slate-400" />
            )}
            {selectedIds.length > 0 ? `${selectedIds.length} Selected` : 'Select All'}
          </button>

          {selectedIds.length >= 2 && (
            <button
              onClick={() => onOpenCompare(selectedIds)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-azure-600 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-azure-700"
            >
              <Columns2 className="h-3.5 w-3.5" />
              Compare ({selectedIds.length})
            </button>
          )}

          {selectedIds.length > 0 && (
            <button
              onClick={() => setDeleteTarget('bulk')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-rose-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Selected
            </button>
          )}
        </div>
      </div>

      {/* Gallery Grid */}
      {loading && images.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
          {[...Array(8)].map((_, i) => (
            <div key={i} className="h-64 animate-pulse rounded-2xl bg-white shadow-card" />
          ))}
        </div>
      ) : filteredImages.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center">
          <Sparkles className="mx-auto h-10 w-10 text-slate-300" />
          <h4 className="mt-3 text-base font-bold text-slate-700">No photographs match your filter</h4>
          <p className="mt-1 text-xs text-slate-400">
            Upload images above or clear the search/filter criteria.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
          {filteredImages.map((img) => {
            const isSelected = selectedIds.includes(img.id);
            return (
              <div
                key={img.id}
                className={`group relative flex flex-col overflow-hidden rounded-2xl border bg-white shadow-card transition-all duration-200 hover:-translate-y-0.5 ${
                  isSelected ? 'border-brand-500 ring-2 ring-brand-500/20' : 'border-slate-200/80'
                }`}
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100">
                  <img
                    src={img.thumbnail_url}
                    alt={img.filename}
                    onClick={() => onSelectImage(img)}
                    className="h-full w-full cursor-pointer object-cover transition duration-300 group-hover:scale-105"
                  />

                  {/* Selection Checkbox */}
                  <button
                    onClick={() => onToggleSelect(img.id)}
                    className={`absolute left-3 top-3 flex h-7 w-7 items-center justify-center rounded-lg border backdrop-blur-md transition ${
                      isSelected
                        ? 'border-brand-600 bg-brand-600 text-white'
                        : 'border-white/70 bg-slate-900/40 text-white hover:bg-slate-900/70'
                    }`}
                    title="Select photograph"
                  >
                    {isSelected ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
                  </button>

                  {/* Status Pill */}
                  <div className="absolute right-3 top-3 flex gap-1.5">
                    {img.is_recommended && (
                      <span className="rounded-full bg-emerald-500/95 px-2.5 py-0.5 text-[10px] font-bold text-white shadow">
                        Best Copy
                      </span>
                    )}
                    {img.review_status === 'review_redundant' && (
                      <span className="rounded-full bg-amber-500/95 px-2.5 py-0.5 text-[10px] font-bold text-white shadow">
                        Cluster #{img.cluster_id}
                      </span>
                    )}
                  </div>

                  {/* Quick Hover Actions */}
                  <div className="absolute bottom-2.5 right-2.5 flex gap-1.5 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      onClick={() => onSelectImage(img)}
                      className="rounded-lg bg-white/95 p-1.5 text-slate-700 shadow hover:bg-white"
                      title="Preview details"
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => setDeleteTarget(img)}
                      className="rounded-lg bg-white/95 p-1.5 text-rose-600 shadow hover:bg-rose-50"
                      title="Delete photograph"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h4
                        onClick={() => onSelectImage(img)}
                        className="cursor-pointer truncate text-sm font-bold text-slate-900 hover:text-brand-600"
                        title={img.filename}
                      >
                        {img.filename}
                      </h4>
                      <span className="shrink-0 rounded-md bg-brand-50 px-2 py-0.5 text-[11px] font-bold text-brand-700">
                        {img.quality_score}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-500">{img.caption}</p>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-400">
                    <span>
                      {img.width}×{img.height} • {formatBytes(img.file_size)}
                    </span>
                    <span>{formatDate(img.uploaded_at).split(',')[0]}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        loading={deleting}
        title={
          deleteTarget === 'bulk'
            ? `Delete ${selectedIds.length} Selected Photographs?`
            : `Delete "${deleteTarget?.filename}"?`
        }
        description={
          deleteTarget === 'bulk'
            ? `You are about to permanently remove ${selectedIds.length} photograph(s) from disk and update duplicate clusters and FAISS embeddings.`
            : 'This photograph will be permanently removed from disk and re-indexed. This action requires your confirmation.'
        }
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
