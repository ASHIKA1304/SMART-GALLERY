import React, { useEffect, useState } from 'react';
import { Columns2, ShieldCheck, ArrowLeft, Plus, X, Loader2 } from 'lucide-react';
import { api, formatBytes } from '../api/client';

export default function ImageComparison({ allImages, selectedCompareIds, onChangeCompareIds, onBack }) {
  const [comparison, setComparison] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    if (selectedCompareIds.length < 2) {
      setComparison(null);
      return;
    }
    setLoading(true);
    setError(null);
    api
      .compareImages(selectedCompareIds)
      .then((res) => {
        if (active) setComparison(res);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Comparison failed.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedCompareIds]);

  const toggleImage = (id) => {
    if (selectedCompareIds.includes(id)) {
      onChangeCompareIds(selectedCompareIds.filter((x) => x !== id));
    } else if (selectedCompareIds.length < 6) {
      onChangeCompareIds([...selectedCompareIds, id]);
    }
  };

  const bestId = comparison?.recommended_image_id;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-100 bg-white p-5 shadow-card">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <Columns2 className="h-5 w-5 text-azure-600" />
              Side-by-Side Image Quality &amp; Similarity Comparison
            </h2>
            <p className="text-xs text-slate-500">
              Select 2 to 6 photographs to compare resolution, sharpness, clarity, file size, and ORB/pHash/CLIP similarity.
            </p>
          </div>
        </div>
      </div>

      {/* Selector Strip */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
        <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-400">
          Pick Photographs to Compare ({selectedCompareIds.length}/6 selected)
        </p>
        <div className="flex gap-2.5 overflow-x-auto pb-2">
          {allImages.map((img) => {
            const active = selectedCompareIds.includes(img.id);
            return (
              <button
                key={img.id}
                onClick={() => toggleImage(img.id)}
                className={`relative flex w-36 shrink-0 flex-col overflow-hidden rounded-xl border text-left transition ${
                  active
                    ? 'border-brand-600 bg-brand-50/40 ring-2 ring-brand-500/20'
                    : 'border-slate-200 bg-white hover:border-brand-300'
                }`}
              >
                <img src={img.thumbnail_url} alt={img.filename} className="h-20 w-full object-cover" />
                <span
                  className={`absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full text-white ${
                    active ? 'bg-brand-600' : 'bg-slate-900/50'
                  }`}
                >
                  {active ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                </span>
                <div className="p-2">
                  <p className="truncate text-[11px] font-semibold text-slate-800">{img.filename}</p>
                  <p className="text-[10px] text-slate-400">Q: {img.quality_score}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>
      )}

      {selectedCompareIds.length < 2 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center text-sm text-slate-500">
          Select at least <strong>2 photographs</strong> from the strip above (or from My Gallery / Duplicates) to compare side by side.
        </div>
      ) : loading ? (
        <div className="flex items-center justify-center rounded-2xl bg-white py-16 shadow-card">
          <Loader2 className="h-7 w-7 animate-spin text-brand-600" />
          <span className="ml-3 text-sm font-medium text-slate-600">Running pairwise CV &amp; quality comparison...</span>
        </div>
      ) : (
        comparison && (
          <div className="space-y-6">
            {/* Winner Banner */}
            <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-5 py-3.5 text-sm font-medium text-emerald-900">
              <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600" />
              <span>{comparison.recommendation_summary}</span>
            </div>

            {/* Side-by-side Image Cards */}
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {comparison.images.map((img) => {
                const isWinner = img.id === bestId;
                return (
                  <div
                    key={img.id}
                    className={`overflow-hidden rounded-2xl border bg-white shadow-card ${
                      isWinner ? 'border-emerald-400 ring-2 ring-emerald-400/20' : 'border-slate-200'
                    }`}
                  >
                    <div className="relative aspect-[4/3] bg-slate-900">
                      <img src={img.url} alt={img.filename} className="h-full w-full object-contain" />
                      {isWinner && (
                        <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white shadow">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Recommended Winner
                        </span>
                      )}
                    </div>

                    <div className="p-4">
                      <h4 className="truncate text-sm font-bold text-slate-900">{img.filename}</h4>
                      <div className="mt-3 space-y-2 text-xs">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Overall Quality</span>
                          <span className={`font-bold ${isWinner ? 'text-emerald-600' : 'text-slate-900'}`}>
                            {img.quality_score}/100
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Sharpness</span>
                          <span className="font-semibold text-slate-800">{img.sharpness_score}/100</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Clarity</span>
                          <span className="font-semibold text-slate-800">{img.clarity_score}/100</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Dimensions</span>
                          <span className="font-semibold text-slate-800">
                            {img.width} × {img.height} px
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">File Size</span>
                          <span className="font-semibold text-slate-800">{formatBytes(img.file_size)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Laplacian Var</span>
                          <span className="font-mono text-slate-700">
                            {img.quality_metrics?.laplacian_variance ?? '—'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pairwise Similarity Table */}
            <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-card">
              <div className="border-b border-slate-100 px-5 py-3.5">
                <h3 className="text-sm font-bold text-slate-900">Pairwise Visual Similarity Metrics</h3>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5">Image Pair</th>
                    <th className="px-5 py-2.5">Combined Similarity</th>
                    <th className="px-5 py-2.5">pHash Distance</th>
                    <th className="px-5 py-2.5">ORB / RANSAC Inliers</th>
                    <th className="px-5 py-2.5">Homography Valid</th>
                    <th className="px-5 py-2.5">CLIP Cosine</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {comparison.pairwise_comparisons.map((p, idx) => (
                    <tr key={idx}>
                      <td className="px-5 py-3 font-semibold text-slate-800">
                        {p.filename_1} vs {p.filename_2}
                      </td>
                      <td className="px-5 py-3 font-bold text-brand-700">{p.similarity_score}%</td>
                      <td className="px-5 py-3">{p.phash_distance} bits</td>
                      <td className="px-5 py-3">
                        {p.orb_matches} matches / {p.ransac_inliers} inliers
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            p.valid_homography ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {p.valid_homography ? 'Verified' : 'No Match'}
                        </span>
                      </td>
                      <td className="px-5 py-3">{p.clip_similarity != null ? p.clip_similarity : 'N/A'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}
    </div>
  );
}
