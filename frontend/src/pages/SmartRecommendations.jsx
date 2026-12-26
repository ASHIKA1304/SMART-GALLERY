import React, { useState } from 'react';
import {
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  Columns2,
  Trash2,
  Award,
  HardDrive,
  CheckCircle2,
} from 'lucide-react';
import { api, formatBytes } from '../api/client';
import ConfirmDeleteModal from '../components/ConfirmDeleteModal';

export default function SmartRecommendations({
  recommendations,
  loading,
  onRefresh,
  onSelectImage,
  onOpenCompare,
}) {
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteImage(deleteTarget.id);
      setDeleteTarget(null);
      await onRefresh();
    } finally {
      setDeleting(false);
    }
  };

  const handleKeepDecision = async (clusterId, imageId) => {
    await api.updateClusterReview(clusterId, imageId, 'kept_by_user');
    await onRefresh();
  };

  const clusterRecs = recommendations?.cluster_recommendations || [];
  const topQuality = recommendations?.top_quality_photographs || [];
  const lowQuality = recommendations?.low_quality_candidates || [];

  return (
    <div className="space-y-6">
      {/* Banner */}
      <div className="rounded-2xl border border-brand-100 bg-white p-6 shadow-card">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
              <Sparkles className="h-5 w-5 text-brand-600" />
              Intelligent Quality-Aware Media Recommendations
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Evaluates sharpness (Laplacian &amp; Tenengrad), clarity (contrast &amp; entropy), resolution, and
              exposure balance to recommend the best photograph per cluster—while keeping final delete control
              strictly with you.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-700">
            <HardDrive className="h-4 w-4" />
            Reclaimable space: {formatBytes(recommendations?.total_reclaimable_bytes ?? 0)}
          </div>
        </div>
      </div>

      {loading && !recommendations ? (
        <div className="h-56 animate-pulse rounded-2xl bg-white shadow-card" />
      ) : (
        <>
          {/* Cluster-Based Best-Copy Recommendations */}
          <div className="space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              Cluster Retention Recommendations ({clusterRecs.length})
            </h3>

            {clusterRecs.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-center">
                <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-500" />
                <p className="mt-2 text-sm font-semibold text-slate-700">
                  No duplicate clusters requiring retention decisions
                </p>
              </div>
            ) : (
              clusterRecs.map((rec) => {
                const best = rec.best_image;
                const allIds = [best.id, ...rec.other_versions.map((o) => o.id)];
                return (
                  <div
                    key={rec.cluster_id}
                    className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700">
                          Cluster #{rec.cluster_id}
                        </span>
                        <span className="rounded-full bg-azure-50 px-3 py-1 text-xs font-semibold text-azure-700">
                          {rec.primary_category}
                        </span>
                        <span className="text-xs text-slate-500">
                          {1 + rec.other_versions.length} versions • {rec.avg_similarity}% avg similarity
                        </span>
                      </div>
                      <button
                        onClick={() => onOpenCompare(allIds)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-azure-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-azure-700"
                      >
                        <Columns2 className="h-3.5 w-3.5" />
                        Compare Side-by-Side
                      </button>
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
                      {/* Best Recommended */}
                      <div className="rounded-2xl border-2 border-emerald-300 bg-emerald-50/30 p-4 lg:col-span-5">
                        <div className="mb-2.5 flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Best Recommended Photograph
                          </span>
                          <span className="text-sm font-extrabold text-emerald-700">
                            {best.quality_score}/100
                          </span>
                        </div>
                        <div className="flex gap-3.5">
                          <img
                            src={best.thumbnail_url}
                            alt={best.filename}
                            onClick={() => onSelectImage(best)}
                            className="h-28 w-32 shrink-0 cursor-pointer rounded-xl object-cover"
                          />
                          <div className="min-w-0 flex-1 text-xs">
                            <p className="truncate text-sm font-bold text-slate-900">{best.filename}</p>
                            <p className="mt-1 text-slate-600">
                              Resolution: <strong>{best.width}×{best.height}</strong>
                            </p>
                            <p className="text-slate-600">
                              Sharpness: <strong>{best.sharpness_score}/100</strong>
                            </p>
                            <p className="text-slate-600">
                              Clarity: <strong>{best.clarity_score}/100</strong> • {formatBytes(best.file_size)}
                            </p>
                          </div>
                        </div>
                        <p className="mt-3 rounded-xl bg-white/90 p-2.5 text-xs leading-relaxed text-slate-700">
                          {rec.explanation}
                        </p>
                      </div>

                      {/* Lower-Quality Versions for Review */}
                      <div className="space-y-3 lg:col-span-7">
                        <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                          Other Versions Flagged for User Review ({rec.other_versions.length})
                        </p>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {rec.other_versions.map((ver) => (
                            <div
                              key={ver.id}
                              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-3"
                            >
                              <div className="flex gap-3">
                                <img
                                  src={ver.thumbnail_url}
                                  alt={ver.filename}
                                  onClick={() => onSelectImage(ver)}
                                  className="h-16 w-20 shrink-0 cursor-pointer rounded-lg object-cover"
                                />
                                <div className="min-w-0 flex-1 text-xs">
                                  <p className="truncate font-bold text-slate-900">{ver.filename}</p>
                                  <p className="text-slate-500">
                                    {ver.width}×{ver.height} • {formatBytes(ver.file_size)}
                                  </p>
                                  <p className="mt-0.5 font-semibold text-amber-700">
                                    Quality: {ver.quality_score}/100 (Sharpness {ver.sharpness_score})
                                  </p>
                                </div>
                              </div>

                              <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2">
                                {ver.review_status === 'kept_by_user' ? (
                                  <span className="text-[11px] font-semibold text-emerald-700">
                                    Marked Keep by User
                                  </span>
                                ) : (
                                  <button
                                    onClick={() => handleKeepDecision(rec.cluster_id, ver.id)}
                                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                  >
                                    Keep Anyway
                                  </button>
                                )}
                                <button
                                  onClick={() => setDeleteTarget(ver)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Review &amp; Delete
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Top Quality Gallery Showcase */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card">
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Award className="h-5 w-5 text-brand-600" />
              Highest-Quality Photographs in Collection
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              Ranked by composite sharpness, clarity, resolution, and balanced exposure
            </p>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {topQuality.map((img, idx) => (
                <button
                  key={img.id}
                  onClick={() => onSelectImage(img)}
                  className="group overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-left transition hover:border-brand-300 hover:shadow-md"
                >
                  <div className="relative aspect-[4/3] overflow-hidden bg-slate-100">
                    <img
                      src={img.thumbnail_url}
                      alt={img.filename}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                    <span className="gradient-accent absolute left-2.5 top-2.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white">
                      #{idx + 1} • {img.quality_score}
                    </span>
                  </div>
                  <div className="p-3">
                    <p className="truncate text-xs font-bold text-slate-900">{img.filename}</p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Sharpness {img.sharpness_score} • {img.width}×{img.height}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {lowQuality.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-amber-900">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Low-Quality Candidates for Optional Review ({lowQuality.length})
              </h3>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {lowQuality.map((img) => (
                  <div
                    key={img.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <img
                        src={img.thumbnail_url}
                        alt={img.filename}
                        onClick={() => onSelectImage(img)}
                        className="h-12 w-14 shrink-0 cursor-pointer rounded-lg object-cover"
                      />
                      <div className="min-w-0">
                        <p className="truncate font-bold text-slate-900">{img.filename}</p>
                        <p className="text-amber-700">
                          Score {img.quality_score}/100 • {img.width}×{img.height}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setDeleteTarget(img)}
                      className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-600 hover:bg-rose-100"
                      title="Delete photograph"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        loading={deleting}
        title={`Delete "${deleteTarget?.filename}"?`}
        description="Confirm removal of this lower-quality version. Smart Gallery AI never auto-deletes any photograph."
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
