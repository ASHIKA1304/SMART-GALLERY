import React, { useState } from 'react';
import {
  CopyCheck,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Columns2,
  ShieldCheck,
  AlertTriangle,
  Layers,
  Trash2,
  CheckCircle2,
} from 'lucide-react';
import { api, formatBytes } from '../api/client';
import ConfirmDeleteModal from '../components/ConfirmDeleteModal';

export default function DuplicateDetection({
  duplicates,
  loading,
  onRefresh,
  onSelectImage,
  onOpenCompare,
}) {
  const [scanning, setScanning] = useState(false);
  const [expandedIds, setExpandedIds] = useState({});
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const toggleExpand = (cid) => {
    setExpandedIds((prev) => ({ ...prev, [cid]: !prev[cid] }));
  };

  const handleRescan = async () => {
    setScanning(true);
    try {
      await api.rescanDuplicates();
      await onRefresh();
    } finally {
      setScanning(false);
    }
  };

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

  const clusters = duplicates?.clusters || [];

  return (
    <div className="space-y-6">
      {/* Header & Pipeline Explanation */}
      <div className="rounded-2xl border border-brand-100 bg-white p-6 shadow-card">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
              <CopyCheck className="h-5 w-5 text-brand-600" />
              Multi-Stage Near-Duplicate Detection &amp; Clustering
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Identifies exact duplicates, resized, cropped, rotated, compressed, and brightness/contrast-adjusted
              versions using a 5-stage computer vision pipeline—rejecting unrelated scenes with similar colors.
            </p>
          </div>
          <button
            onClick={handleRescan}
            disabled={scanning}
            className="gradient-accent inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-glow transition hover:opacity-95 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Running 5-Stage Scan...' : 'Re-run Detection Pipeline'}
          </button>
        </div>

        {/* 5-Stage Pipeline Pills */}
        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-5">
          {[
            ['Stage 1', 'Perceptual Hashing (pHash)'],
            ['Stage 2', 'ORB Local Keypoints'],
            ['Stage 3', 'RANSAC Homography'],
            ['Stage 4', 'CLIP Similarity Verification'],
            ['Stage 5', 'Duplicate Clustering'],
          ].map(([stage, desc]) => (
            <div key={stage} className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-brand-600">{stage}</p>
              <p className="mt-0.5 text-xs font-semibold text-slate-800">{desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Summary Bar */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
          <p className="text-xs font-semibold uppercase text-slate-400">Detected Clusters</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{duplicates?.cluster_count ?? 0}</p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
          <p className="text-xs font-semibold uppercase text-slate-400">Confirmed Duplicate Pairs</p>
          <p className="mt-1 text-2xl font-bold text-azure-600">{duplicates?.total_confirmed_pairs ?? 0}</p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
          <p className="text-xs font-semibold uppercase text-slate-400">Redundant Copies for Review</p>
          <p className="mt-1 text-2xl font-bold text-amber-600">{duplicates?.total_redundant_images ?? 0}</p>
        </div>
      </div>

      {/* Clusters List */}
      {loading && !duplicates ? (
        <div className="h-48 animate-pulse rounded-2xl bg-white shadow-card" />
      ) : clusters.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
          <h3 className="mt-3 text-base font-bold text-slate-800">No duplicate clusters found</h3>
          <p className="mt-1 text-xs text-slate-500">
            All photographs in your gallery are currently unique. Upload edited, cropped, or resized copies to test.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {clusters.map((cluster) => {
            const isExpanded = Boolean(expandedIds[cluster.id]);
            const rep = cluster.representative;
            const others = cluster.members.filter((m) => m.id !== rep?.id);
            const firstPair = cluster.pairs[0];

            return (
              <div
                key={cluster.id}
                className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card"
              >
                {/* Cluster Summary Row */}
                <div className="p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700">
                        <Layers className="h-3.5 w-3.5" />
                        Cluster #{cluster.id}
                      </span>
                      <span className="rounded-full bg-azure-50 px-3 py-1 text-xs font-semibold text-azure-700">
                        {cluster.primary_category}
                      </span>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                        {cluster.member_count} Images
                      </span>
                      <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                        Avg Similarity: {cluster.avg_similarity}%
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => onOpenCompare(cluster.members.map((m) => m.id))}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-azure-200 bg-azure-50 px-3 py-1.5 text-xs font-semibold text-azure-700 hover:bg-azure-100"
                      >
                        <Columns2 className="h-3.5 w-3.5" />
                        Compare All
                      </button>
                      <button
                        onClick={() => toggleExpand(cluster.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        {isExpanded ? (
                          <>
                            Collapse Cluster <ChevronUp className="h-4 w-4" />
                          </>
                        ) : (
                          <>
                            Expand Cluster ({cluster.member_count}) <ChevronDown className="h-4 w-4" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Original vs Duplicate Preview */}
                  {rep && (
                    <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
                      <div className="flex items-center gap-3.5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                        <img
                          src={rep.thumbnail_url}
                          alt={rep.filename}
                          onClick={() => onSelectImage(rep)}
                          className="h-20 w-24 shrink-0 cursor-pointer rounded-lg object-cover"
                        />
                        <div className="min-w-0">
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-emerald-700">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Original / Recommended
                          </span>
                          <p className="truncate text-sm font-bold text-slate-900">{rep.filename}</p>
                          <p className="text-xs text-slate-500">
                            {rep.width}×{rep.height} • {formatBytes(rep.file_size)}
                          </p>
                          <p className="mt-0.5 text-xs font-semibold text-emerald-700">
                            Quality: {rep.quality_score}/100
                          </p>
                        </div>
                      </div>

                      {others[0] && (
                        <div className="flex items-center gap-3.5 rounded-xl border border-amber-200 bg-amber-50/40 p-3">
                          <img
                            src={others[0].thumbnail_url}
                            alt={others[0].filename}
                            onClick={() => onSelectImage(others[0])}
                            className="h-20 w-24 shrink-0 cursor-pointer rounded-lg object-cover"
                          />
                          <div className="min-w-0">
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-amber-700">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              Near-Duplicate ({others.length} copy{others.length > 1 ? 's' : ''})
                            </span>
                            <p className="truncate text-sm font-bold text-slate-900">{others[0].filename}</p>
                            <p className="text-xs text-slate-500">
                              {others[0].width}×{others[0].height} • {formatBytes(others[0].file_size)}
                            </p>
                            <p className="mt-0.5 text-xs font-semibold text-amber-700">
                              Quality: {others[0].quality_score}/100
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-col justify-center rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-xs">
                        <p className="font-semibold text-slate-700">
                          Method: <span className="text-brand-700">{firstPair?.detection_method || 'Multi-Stage CV'}</span>
                        </p>
                        {firstPair && (
                          <p className="mt-1 text-slate-500">
                            pHash dist: <strong>{firstPair.phash_distance}</strong> • ORB matches:{' '}
                            <strong>{firstPair.orb_matches}</strong> • RANSAC inliers:{' '}
                            <strong>{firstPair.ransac_inliers}</strong>
                          </p>
                        )}
                        <p className="mt-1.5 text-[11px] text-slate-500">{cluster.recommendation_reason}</p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Expanded Cluster Inspection */}
                {isExpanded && (
                  <div className="border-t border-slate-100 bg-slate-50/70 p-5">
                    <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">
                      All Photographs in Cluster #{cluster.id} (Ranked by Quality)
                    </h4>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {cluster.members.map((member) => (
                        <div
                          key={member.id}
                          className={`flex flex-col justify-between rounded-xl border bg-white p-3.5 ${
                            member.is_recommended ? 'border-emerald-300 ring-1 ring-emerald-200' : 'border-slate-200'
                          }`}
                        >
                          <div>
                            <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-slate-100">
                              <img
                                src={member.thumbnail_url}
                                alt={member.filename}
                                onClick={() => onSelectImage(member)}
                                className="h-full w-full cursor-pointer object-cover"
                              />
                              <span
                                className={`absolute left-2 top-2 rounded-full px-2.5 py-0.5 text-[10px] font-bold text-white ${
                                  member.is_recommended ? 'bg-emerald-600' : 'bg-amber-600'
                                }`}
                              >
                                {member.is_recommended ? 'Rank #1 • Keep' : `Rank #${member.quality_rank} • Review`}
                              </span>
                            </div>
                            <p className="mt-2.5 truncate text-sm font-bold text-slate-900">{member.filename}</p>
                            <div className="mt-1 grid grid-cols-2 gap-1 text-[11px] text-slate-500">
                              <span>Res: {member.width}×{member.height}</span>
                              <span>Size: {formatBytes(member.file_size)}</span>
                              <span>Quality: <strong className="text-slate-800">{member.quality_score}</strong></span>
                              <span>Sharpness: <strong className="text-slate-800">{member.sharpness_score}</strong></span>
                            </div>
                          </div>

                          <div className="mt-3 flex gap-2 border-t border-slate-100 pt-2.5">
                            <button
                              onClick={() => onSelectImage(member)}
                              className="flex-1 rounded-lg border border-slate-200 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              Inspect
                            </button>
                            {!member.is_recommended && (
                              <button
                                onClick={() => setDeleteTarget(member)}
                                className="inline-flex items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Remove
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Pairwise Verification Matrix */}
                    {cluster.pairs.length > 0 && (
                      <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200 bg-white">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-100 bg-slate-50 text-[11px] uppercase text-slate-500">
                            <tr>
                              <th className="px-4 py-2.5">Pair</th>
                              <th className="px-4 py-2.5">Category</th>
                              <th className="px-4 py-2.5">Similarity</th>
                              <th className="px-4 py-2.5">pHash Dist</th>
                              <th className="px-4 py-2.5">ORB / RANSAC Inliers</th>
                              <th className="px-4 py-2.5">CLIP Sim</th>
                              <th className="px-4 py-2.5">Method</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {cluster.pairs.map((p) => (
                              <tr key={p.id}>
                                <td className="px-4 py-2.5 font-medium text-slate-800">
                                  {p.image_1.filename} ↔ {p.image_2.filename}
                                </td>
                                <td className="px-4 py-2.5">
                                  <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">
                                    {p.duplicate_category}
                                  </span>
                                </td>
                                <td className="px-4 py-2.5 font-bold text-emerald-700">{p.similarity_score}%</td>
                                <td className="px-4 py-2.5">{p.phash_distance} bits</td>
                                <td className="px-4 py-2.5">
                                  {p.orb_matches} matches / <strong>{p.ransac_inliers}</strong> inliers (
                                  {Math.round(p.inlier_ratio * 100)}%)
                                </td>
                                <td className="px-4 py-2.5">
                                  {p.clip_similarity != null ? p.clip_similarity : 'N/A'}
                                </td>
                                <td className="px-4 py-2.5 text-slate-500">{p.detection_method}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        loading={deleting}
        title={`Delete Redundant Copy "${deleteTarget?.filename}"?`}
        description="Smart Gallery AI never deletes photographs automatically. Confirm to permanently delete this lower-quality redundant copy."
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
