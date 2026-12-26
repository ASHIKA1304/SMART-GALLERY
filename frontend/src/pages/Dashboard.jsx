import React from 'react';
import {
  Images,
  CopyCheck,
  Sparkles,
  Layers,
  CheckCircle2,
  HardDrive,
  ArrowRight,
  Cpu,
  BarChart3,
} from 'lucide-react';
import StatCard from '../components/StatCard';
import ModelStatusBadge from '../components/ModelStatusBadge';
import { formatBytes, formatDate } from '../api/client';

export default function Dashboard({ stats, loading, onNavigate, onSelectImage }) {
  if (loading && !stats) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-32 rounded-2xl bg-white p-5 shadow-card" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="h-72 rounded-2xl bg-white p-6 shadow-card" />
          <div className="h-72 rounded-2xl bg-white p-6 shadow-card" />
        </div>
      </div>
    );
  }

  const s = stats || {};
  const totalImages = s.total_images ?? 0;
  const qualityDist = s.quality_distribution || [];
  const dupCategories = s.duplicate_categories || [];
  const recentUploads = s.recent_uploads || [];
  const modelStatus = s.model_status || {};

  const maxQualityCount = Math.max(1, ...qualityDist.map((d) => d.count));
  const maxDupCount = Math.max(1, ...dupCategories.map((d) => d.count));

  return (
    <div className="space-y-6">
      {/* Top Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-brand-100 bg-white p-6 shadow-card">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
              <Sparkles className="h-3.5 w-3.5" />
              Unified Semantic Search, Duplicate Analysis &amp; Quality Recommendation
            </div>
            <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-slate-900">
              Collection Intelligence Overview
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Live statistics computed directly from your indexed gallery ({formatBytes(s.total_storage_bytes)} total,{' '}
              <span className="font-semibold text-brand-600">
                {formatBytes(s.reclaimable_storage_bytes)}
              </span>{' '}
              reclaimable from redundant copies).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onNavigate('search')}
              className="gradient-accent inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-glow transition hover:opacity-95"
            >
              Try Semantic Search
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              onClick={() => onNavigate('gallery')}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50/40"
            >
              Upload Photos
            </button>
          </div>
        </div>
      </div>

      {/* KPI Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          title="Total Uploaded"
          value={totalImages}
          subtitle={formatBytes(s.total_storage_bytes)}
          icon={Images}
          accent="purple"
        />
        <StatCard
          title="Duplicates Detected"
          value={s.duplicate_images ?? 0}
          subtitle="Redundant copies flagged"
          icon={CopyCheck}
          accent="amber"
        />
        <StatCard
          title="Unique Photographs"
          value={s.unique_photographs ?? 0}
          subtitle="Distinct visual assets"
          icon={CheckCircle2}
          accent="emerald"
        />
        <StatCard
          title="Image Clusters"
          value={s.cluster_count ?? 0}
          subtitle="Grouped by ORB + RANSAC"
          icon={Layers}
          accent="blue"
        />
        <StatCard
          title="Recommended"
          value={s.recommended_photographs ?? 0}
          subtitle={`Avg quality ${s.avg_quality_score ?? 0}/100`}
          icon={Sparkles}
          accent="indigo"
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Quality Distribution Chart */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <BarChart3 className="h-4 w-4 text-brand-600" />
                Image Quality Distribution
              </h3>
              <p className="text-xs text-slate-400">
                Composite score (Sharpness, Clarity, Resolution &amp; Exposure)
              </p>
            </div>
            <span className="rounded-lg bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
              Avg {s.avg_quality_score ?? 0}/100
            </span>
          </div>

          {totalImages === 0 ? (
            <p className="py-12 text-center text-sm text-slate-400">Upload photographs to view quality analytics.</p>
          ) : (
            <div className="space-y-4">
              {qualityDist.map((bucket, idx) => {
                const pct = Math.round((bucket.count / maxQualityCount) * 100);
                const colors = ['bg-emerald-500', 'bg-azure-500', 'bg-amber-500', 'bg-rose-500'];
                return (
                  <div key={bucket.label}>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">{bucket.label}</span>
                      <span className="font-semibold text-slate-900">
                        {bucket.count} {bucket.count === 1 ? 'photo' : 'photos'}
                      </span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${colors[idx % colors.length]}`}
                        style={{ width: `${bucket.count === 0 ? 0 : Math.max(6, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Duplicate Breakdown & Storage Chart */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Layers className="h-4 w-4 text-azure-600" />
                Near-Duplicate Transformation Breakdown
              </h3>
              <p className="text-xs text-slate-400">
                Detected across pHash, ORB local features &amp; RANSAC homography
              </p>
            </div>
            <button
              onClick={() => onNavigate('duplicates')}
              className="text-xs font-semibold text-azure-600 hover:underline"
            >
              Inspect Clusters
            </button>
          </div>

          {dupCategories.length === 0 ? (
            <div className="flex h-44 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 text-center">
              <CheckCircle2 className="h-8 w-8 text-emerald-500" />
              <p className="mt-2 text-sm font-medium text-slate-600">No duplicate pairs currently detected</p>
              <p className="text-xs text-slate-400">Upload resized, cropped, or edited versions to test detection.</p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {dupCategories.map((cat) => {
                const pct = Math.round((cat.count / maxDupCount) * 100);
                return (
                  <div key={cat.category}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">{cat.category}</span>
                      <span className="font-semibold text-slate-900">{cat.count} pairs</span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="gradient-accent h-full rounded-full transition-all duration-500"
                        style={{ width: `${Math.max(8, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}

              <div className="mt-4 flex items-center justify-between rounded-xl bg-azure-50/70 p-3.5 text-xs">
                <span className="flex items-center gap-2 font-medium text-azure-800">
                  <HardDrive className="h-4 w-4 text-azure-600" />
                  Potential Storage Reclaimable (Review Queue)
                </span>
                <span className="font-bold text-azure-900">{formatBytes(s.reclaimable_storage_bytes)}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Model Runtime Status + Recent Uploads */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Cpu className="h-4 w-4 text-brand-600" />
            AI &amp; Vision Engine Status
          </h3>
          <p className="mt-1 text-xs text-slate-400">Transparent runtime execution status</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <ModelStatusBadge
              label={modelStatus?.clip?.available ? 'CLIP ViT-B/32 Active' : 'CLIP Fallback'}
              active={Boolean(modelStatus?.clip?.available)}
              detail={modelStatus?.clip?.detail}
            />
            <ModelStatusBadge
              label={modelStatus?.faiss?.available ? 'FAISS Vector Index' : 'Numpy Fallback'}
              active={Boolean(modelStatus?.faiss?.available)}
              detail={modelStatus?.faiss?.detail}
            />
            <ModelStatusBadge
              label={modelStatus?.blip?.available ? 'BLIP Captioning' : 'CLIP Zero-Shot Tags'}
              active={Boolean(modelStatus?.blip?.available)}
              detail={modelStatus?.blip?.detail}
            />
            <ModelStatusBadge label="pHash + ORB + RANSAC" active={true} detail="OpenCV Multi-stage CV" />
          </div>
          <div className="mt-4 space-y-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            <p>
              <span className="font-semibold text-slate-800">CLIP:</span> {modelStatus?.clip?.detail || '—'}
            </p>
            <p>
              <span className="font-semibold text-slate-800">Captioning:</span> {modelStatus?.blip?.detail || '—'}
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">Recent Uploads</h3>
              <p className="text-xs text-slate-400">Click any photograph to inspect features &amp; quality scores</p>
            </div>
            <button
              onClick={() => onNavigate('gallery')}
              className="text-xs font-semibold text-brand-600 hover:underline"
            >
              View All ({totalImages})
            </button>
          </div>

          {recentUploads.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-400">No photographs uploaded yet.</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {recentUploads.map((img) => (
                <button
                  key={img.id}
                  onClick={() => onSelectImage(img)}
                  className="group relative overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50 text-left transition hover:border-brand-300 hover:shadow-md"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                    <img
                      src={img.thumbnail_url}
                      alt={img.filename}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                  </div>
                  <div className="p-2.5">
                    <p className="truncate text-xs font-semibold text-slate-800">{img.filename}</p>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                      <span>{img.width}×{img.height}</span>
                      <span className="font-semibold text-brand-600">Q: {img.quality_score}</span>
                    </div>
                    <p className="mt-0.5 truncate text-[10px] text-slate-400">{formatDate(img.uploaded_at)}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
