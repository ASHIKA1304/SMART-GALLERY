import React, { useCallback, useEffect, useState } from 'react';
import { Menu, RefreshCw, AlertCircle } from 'lucide-react';
import { api } from './api/client';
import Sidebar from './components/Sidebar';
import ImagePreviewModal from './components/ImagePreviewModal';
import ConfirmDeleteModal from './components/ConfirmDeleteModal';
import Dashboard from './pages/Dashboard';
import MyGallery from './pages/MyGallery';
import SemanticSearch from './pages/SemanticSearch';
import DuplicateDetection from './pages/DuplicateDetection';
import SmartRecommendations from './pages/SmartRecommendations';
import ImageComparison from './pages/ImageComparison';
import Settings from './pages/Settings';

const PAGE_TITLES = {
  dashboard: 'Dashboard',
  gallery: 'My Gallery',
  search: 'Semantic Search',
  duplicates: 'Duplicate Detection',
  recommendations: 'Smart Recommendations',
  compare: 'Image Comparison Studio',
  settings: 'Settings',
};

export default function App() {
  const [activePage, setActivePage] = useState('dashboard');
  const [prevPage, setPrevPage] = useState('gallery');
  const [mobileOpen, setMobileOpen] = useState(false);

  const [stats, setStats] = useState(null);
  const [images, setImages] = useState([]);
  const [duplicates, setDuplicates] = useState(null);
  const [recommendations, setRecommendations] = useState(null);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState(null);

  const [previewImage, setPreviewImage] = useState(null);
  const [singleDeleteTarget, setSingleDeleteTarget] = useState(null);
  const [deletingSingle, setDeletingSingle] = useState(false);

  const [selectedGalleryIds, setSelectedGalleryIds] = useState([]);
  const [compareIds, setCompareIds] = useState([]);

  const loadAllData = useCallback(async () => {
    setLoading(true);
    setApiError(null);
    try {
      const [statsData, imgsData, dupData, recData] = await Promise.all([
        api.getStats(),
        api.getImages(),
        api.getDuplicates(),
        api.getRecommendations(),
      ]);
      setStats(statsData);
      setImages(imgsData.images || []);
      setDuplicates(dupData);
      setRecommendations(recData);
    } catch (err) {
      setApiError(err.message || 'Unable to connect to SMART GALLERY AI backend API.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  const navigate = (page) => {
    if (page !== 'compare') setPrevPage(activePage === 'compare' ? 'gallery' : activePage);
    setActivePage(page);
  };

  const openCompareWithIds = (ids) => {
    setPrevPage(activePage === 'compare' ? 'gallery' : activePage);
    if (ids && ids.length > 0) {
      setCompareIds(ids.slice(0, 6));
    } else if (compareIds.length < 2 && images.length >= 2) {
      setCompareIds([images[0].id, images[1].id]);
    }
    setActivePage('compare');
  };

  const addToCompare = (id) => {
    setCompareIds((prev) => {
      const next = prev.includes(id) ? prev : [...prev, id].slice(-6);
      return next;
    });
    setPrevPage(activePage === 'compare' ? 'gallery' : activePage);
    setActivePage('compare');
  };

  const handleConfirmSingleDelete = async () => {
    if (!singleDeleteTarget) return;
    setDeletingSingle(true);
    try {
      await api.deleteImage(singleDeleteTarget.id);
      setPreviewImage(null);
      setSingleDeleteTarget(null);
      await loadAllData();
    } finally {
      setDeletingSingle(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-[#f7f8fc]">
      <Sidebar
        activePage={activePage}
        onNavigate={navigate}
        stats={stats}
        modelStatus={stats?.model_status}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        compareCount={compareIds.length}
        onOpenCompare={() => openCompareWithIds(compareIds)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200/80 bg-white/85 px-4 py-3.5 backdrop-blur-md sm:px-8">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h2 className="text-lg font-bold text-slate-900">{PAGE_TITLES[activePage]}</h2>
              <p className="hidden text-xs text-slate-400 sm:block">
                SMART GALLERY AI • Semantic Search, Near-Duplicate Detection &amp; Media Recommendation
              </p>
            </div>
          </div>

          <button
            onClick={loadAllData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50/40 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </header>

        {/* Main Content */}
        <main className="flex-1 p-4 sm:p-8">
          {apiError && (
            <div className="mb-6 flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{apiError}</span>
              </div>
              <button
                onClick={loadAllData}
                className="rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-700"
              >
                Retry
              </button>
            </div>
          )}

          {activePage === 'dashboard' && (
            <Dashboard
              stats={stats}
              loading={loading}
              onNavigate={navigate}
              onSelectImage={setPreviewImage}
            />
          )}

          {activePage === 'gallery' && (
            <MyGallery
              images={images}
              loading={loading}
              onRefresh={loadAllData}
              onSelectImage={setPreviewImage}
              selectedIds={selectedGalleryIds}
              onToggleSelect={(id) =>
                setSelectedGalleryIds((prev) =>
                  prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                )
              }
              onClearSelection={() => setSelectedGalleryIds([])}
              onSelectAll={(ids) => setSelectedGalleryIds(ids)}
              onOpenCompare={(ids) => openCompareWithIds(ids)}
            />
          )}

          {activePage === 'search' && (
            <SemanticSearch
              onSelectImage={setPreviewImage}
              onNavigateDuplicates={() => navigate('duplicates')}
            />
          )}

          {activePage === 'duplicates' && (
            <DuplicateDetection
              duplicates={duplicates}
              loading={loading}
              onRefresh={loadAllData}
              onSelectImage={setPreviewImage}
              onOpenCompare={(ids) => openCompareWithIds(ids)}
            />
          )}

          {activePage === 'recommendations' && (
            <SmartRecommendations
              recommendations={recommendations}
              loading={loading}
              onRefresh={loadAllData}
              onSelectImage={setPreviewImage}
              onOpenCompare={(ids) => openCompareWithIds(ids)}
            />
          )}

          {activePage === 'compare' && (
            <ImageComparison
              allImages={images}
              selectedCompareIds={compareIds}
              onChangeCompareIds={setCompareIds}
              onBack={() => navigate(prevPage)}
            />
          )}

          {activePage === 'settings' && <Settings onRefresh={loadAllData} />}
        </main>
      </div>

      <ImagePreviewModal
        image={previewImage}
        onClose={() => setPreviewImage(null)}
        onDeleteRequest={(img) => setSingleDeleteTarget(img)}
        onAddToCompare={addToCompare}
      />

      <ConfirmDeleteModal
        open={Boolean(singleDeleteTarget)}
        loading={deletingSingle}
        title={`Delete "${singleDeleteTarget?.filename}"?`}
        description="Confirm permanent removal of this photograph from your gallery and vector index."
        onCancel={() => setSingleDeleteTarget(null)}
        onConfirm={handleConfirmSingleDelete}
      />
    </div>
  );
}
