import React from 'react';
import {
  LayoutDashboard,
  Images,
  Search,
  CopyCheck,
  Sparkles,
  Settings,
  Cpu,
  Columns2,
  X,
} from 'lucide-react';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'gallery', label: 'My Gallery', icon: Images },
  { id: 'search', label: 'Semantic Search', icon: Search },
  { id: 'duplicates', label: 'Duplicate Detection', icon: CopyCheck },
  { id: 'recommendations', label: 'Smart Recommendations', icon: Sparkles },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function Sidebar({
  activePage,
  onNavigate,
  stats,
  modelStatus,
  mobileOpen,
  onCloseMobile,
  compareCount,
  onOpenCompare,
}) {
  const clipActive = modelStatus?.clip?.available;
  const faissActive = modelStatus?.faiss?.available;

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-sm lg:hidden"
          onClick={onCloseMobile}
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-slate-200/80 bg-white transition-transform duration-300 lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="gradient-accent flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-glow">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900">SMART GALLERY AI</h1>
              <p className="text-[11px] font-medium text-brand-600">IEEE Vision &amp; Retrieval Framework</p>
            </div>
          </div>
          <button
            onClick={onCloseMobile}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 lg:hidden"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1.5 overflow-y-auto px-4 py-5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            let badge = null;
            if (item.id === 'gallery' && stats?.total_images != null) {
              badge = stats.total_images;
            } else if (item.id === 'duplicates' && stats?.cluster_count != null) {
              badge = stats.cluster_count;
            } else if (item.id === 'recommendations' && stats?.recommended_photographs != null) {
              badge = stats.recommended_photographs;
            }

            return (
              <button
                key={item.id}
                onClick={() => {
                  onNavigate(item.id);
                  onCloseMobile();
                }}
                className={`group flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                  isActive
                    ? 'gradient-accent text-white shadow-glow'
                    : 'text-slate-600 hover:bg-brand-50/70 hover:text-brand-700'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className={`h-4 w-4 transition-transform group-hover:scale-105 ${
                      isActive ? 'text-white' : 'text-slate-400 group-hover:text-brand-600'
                    }`}
                  />
                  {item.label}
                </span>
                {badge !== null && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                      isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}

          <div className="pt-4">
            <button
              onClick={() => {
                onOpenCompare();
                onCloseMobile();
              }}
              className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-sm font-medium transition-all ${
                activePage === 'compare'
                  ? 'border-azure-500 bg-azure-50 text-azure-700'
                  : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-brand-300 hover:bg-brand-50/40'
              }`}
            >
              <span className="flex items-center gap-3">
                <Columns2 className="h-4 w-4 text-azure-600" />
                Compare Studio
              </span>
              {compareCount > 0 && (
                <span className="rounded-full bg-azure-600 px-2 py-0.5 text-xs font-semibold text-white">
                  {compareCount}
                </span>
              )}
            </button>
          </div>
        </nav>

        <div className="border-t border-slate-100 p-4">
          <div className="rounded-xl bg-slate-50 p-3.5">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-700">
              <Cpu className="h-3.5 w-3.5 text-brand-600" />
              Active AI Pipeline
            </div>
            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">CLIP ViT-B/32</span>
                <span
                  className={`font-semibold ${
                    clipActive ? 'text-emerald-600' : 'text-amber-600'
                  }`}
                >
                  {clipActive ? 'Active' : 'Fallback'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">FAISS Index</span>
                <span
                  className={`font-semibold ${
                    faissActive ? 'text-emerald-600' : 'text-amber-600'
                  }`}
                >
                  {faissActive ? `${modelStatus?.faiss?.indexed_vectors ?? 0} vecs` : 'Fallback'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">pHash + ORB + RANSAC</span>
                <span className="font-semibold text-emerald-600">Active</span>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
