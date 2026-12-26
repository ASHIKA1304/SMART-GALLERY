import React from 'react';
import { X, Trash2, Sparkles, ShieldCheck, Layers, Columns2 } from 'lucide-react';
import { formatBytes, formatDate } from '../api/client';

export default function ImagePreviewModal({ image, onClose, onDeleteRequest, onAddToCompare }) {
  if (!image) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl lg:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative flex flex-1 items-center justify-center bg-slate-900 p-4">
          <img
            src={image.url}
            alt={image.filename}
            className="max-h-[75vh] w-auto rounded-lg object-contain"
          />
          {image.is_recommended && (
            <span className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3 py-1 text-xs font-semibold text-white shadow">
              <ShieldCheck className="h-3.5 w-3.5" />
              Recommended Copy
            </span>
          )}
        </div>

        <div className="flex w-full flex-col justify-between overflow-y-auto border-l border-slate-100 p-6 lg:w-96">
          <div>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="break-all text-lg font-bold text-slate-900">{image.filename}</h3>
                <p className="mt-0.5 text-xs text-slate-400">Uploaded {formatDate(image.uploaded_at)}</p>
              </div>
              <button
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close preview"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 rounded-xl bg-brand-50/60 p-3.5">
              <div className="flex items-center justify-between text-xs font-semibold text-brand-700">
                <span className="flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  Visual Description
                </span>
                <span className="rounded bg-white px-1.5 py-0.5 text-[10px] uppercase text-brand-600">
                  {image.caption_source}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{image.caption || 'No caption available'}</p>
              {image.detected_objects?.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {image.detected_objects.map((obj, idx) => (
                    <span
                      key={idx}
                      className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-700 shadow-sm"
                    >
                      {obj.label} ({Math.round(obj.confidence * 100)}%)
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-2.5">
                <span className="text-slate-400">Dimensions</span>
                <p className="mt-0.5 font-semibold text-slate-800">
                  {image.width} × {image.height} px
                </p>
              </div>
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-2.5">
                <span className="text-slate-400">File Size</span>
                <p className="mt-0.5 font-semibold text-slate-800">{formatBytes(image.file_size)}</p>
              </div>
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-2.5">
                <span className="text-slate-400">Format</span>
                <p className="mt-0.5 font-semibold text-slate-800">{image.format}</p>
              </div>
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-2.5">
                <span className="text-slate-400">Cluster Status</span>
                <p className="mt-0.5 flex items-center gap-1 font-semibold text-slate-800">
                  <Layers className="h-3 w-3 text-brand-600" />
                  {image.cluster_id ? `Cluster #${image.cluster_id}` : 'Unique'}
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Quality Metrics Breakdown
              </h4>
              {[
                ['Overall Quality', image.quality_score, 'bg-brand-600'],
                ['Sharpness (Laplacian/Sobel)', image.sharpness_score, 'bg-azure-600'],
                ['Clarity (Contrast/Entropy)', image.clarity_score, 'bg-indigo-500'],
                ['Resolution', image.resolution_score, 'bg-emerald-500'],
                ['Exposure & Color', image.visual_quality_score, 'bg-violet-500'],
              ].map(([label, val, barColor]) => (
                <div key={label}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-slate-600">{label}</span>
                    <span className="font-semibold text-slate-900">{val}/100</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div className={`h-full rounded-full ${barColor}`} style={{ width: `${val}%` }} />
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-3 text-[11px] text-slate-500">
              <div>
                <span className="font-semibold text-slate-700">pHash:</span>{' '}
                <code className="font-mono text-slate-700">{image.phash}</code>
              </div>
              <div className="mt-1">
                <span className="font-semibold text-slate-700">CLIP Vector:</span>{' '}
                {image.has_clip_embedding ? 'Indexed in FAISS (512-d)' : 'Unavailable (Fallback mode)'}
              </div>
            </div>
          </div>

          <div className="mt-6 flex gap-2.5 border-t border-slate-100 pt-4">
            <button
              onClick={() => {
                onAddToCompare(image.id);
                onClose();
              }}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-azure-200 bg-azure-50 px-3 py-2.5 text-xs font-semibold text-azure-700 transition hover:bg-azure-100"
            >
              <Columns2 className="h-4 w-4" />
              Compare
            </button>
            <button
              onClick={() => onDeleteRequest(image)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
            >
              <Trash2 className="h-4 w-4" />
              Delete
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
