import React, { useEffect, useState } from 'react';
import { Settings as SettingsIcon, Save, RotateCcw, Cpu, CheckCircle2, AlertCircle } from 'lucide-react';
import { api } from '../api/client';

export default function Settings({ onRefresh }) {
  const [settings, setSettings] = useState(null);
  const [models, setModels] = useState(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  const loadSettings = async () => {
    try {
      const data = await api.getSettings();
      setSettings(data.settings);
      setModels(data.models);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const data = await api.updateSettings(settings);
      setSettings(data.settings);
      setModels(data.models);
      setMessage('Configuration saved and duplicate clusters re-evaluated.');
      await onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleResetDemo = async () => {
    setResetting(true);
    setMessage(null);
    setError(null);
    try {
      const res = await api.resetDemo();
      setMessage(`Restored demonstration gallery with ${res.seeded_count} sample photographs.`);
      await onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setResetting(false);
    }
  };

  if (!settings) {
    return <div className="h-64 animate-pulse rounded-2xl bg-white shadow-card" />;
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-brand-100 bg-white p-6 shadow-card">
        <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <SettingsIcon className="h-5 w-5 text-brand-600" />
          Framework Thresholds &amp; AI Model Diagnostics
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Configure perceptual hashing, ORB geometric verification, CLIP thresholds, and inspect honest runtime model status.
        </p>
      </div>

      {message && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-700">
          <CheckCircle2 className="h-4 w-4" />
          {message}
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          <AlertCircle className="h-4 w-4" />
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Parameters Form */}
        <form onSubmit={handleSave} className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card">
          <h3 className="text-base font-bold text-slate-900">Detection &amp; Search Parameters</h3>

          <div>
            <label className="flex justify-between text-xs font-semibold text-slate-700">
              <span>Stage 1: pHash Hamming Distance Threshold</span>
              <span className="text-brand-600">{settings.phash_threshold} bits</span>
            </label>
            <input
              type="range"
              min="4"
              max="28"
              value={settings.phash_threshold}
              onChange={(e) => setSettings({ ...settings, phash_threshold: Number(e.target.value) })}
              className="mt-2 w-full accent-brand-600"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Lower = stricter perceptual hash candidate filtering.
            </p>
          </div>

          <div>
            <label className="flex justify-between text-xs font-semibold text-slate-700">
              <span>Stage 3: Minimum RANSAC Geometric Inliers</span>
              <span className="text-brand-600">{settings.orb_min_inliers} inliers</span>
            </label>
            <input
              type="range"
              min="6"
              max="35"
              value={settings.orb_min_inliers}
              onChange={(e) => setSettings({ ...settings, orb_min_inliers: Number(e.target.value) })}
              className="mt-2 w-full accent-brand-600"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Prevents false positives from unrelated photos with similar colors or backgrounds.
            </p>
          </div>

          <div>
            <label className="flex justify-between text-xs font-semibold text-slate-700">
              <span>Semantic Search Minimum CLIP Cosine</span>
              <span className="text-brand-600">{settings.semantic_min_score}</span>
            </label>
            <input
              type="range"
              min="0.14"
              max="0.28"
              step="0.01"
              value={settings.semantic_min_score}
              onChange={(e) => setSettings({ ...settings, semantic_min_score: Number(e.target.value) })}
              className="mt-2 w-full accent-brand-600"
            />
          </div>

          <label className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-medium text-slate-700">
            <span>Default Duplicate Suppression in Semantic Search</span>
            <input
              type="checkbox"
              checked={Boolean(settings.suppress_duplicates_in_search)}
              onChange={(e) =>
                setSettings({ ...settings, suppress_duplicates_in_search: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-300 text-brand-600"
            />
          </label>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="gradient-accent inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white shadow-glow hover:opacity-95 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save & Re-Scan'}
            </button>
            <button
              type="button"
              disabled={resetting}
              onClick={handleResetDemo}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              {resetting ? 'Restoring...' : 'Reset Demo Dataset'}
            </button>
          </div>
        </form>

        {/* Live Model Status Panel */}
        <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card">
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Cpu className="h-4 w-4 text-brand-600" />
            Live Module &amp; Fallback Audit
          </h3>
          <div className="space-y-3 text-xs">
            {[
              ['CLIP Image-Text Embeddings', models?.clip?.available, models?.clip?.detail],
              ['FAISS Vector Similarity Index', models?.faiss?.available, models?.faiss?.detail],
              ['BLIP Captioning / Zero-Shot Tags', models?.blip?.available, models?.blip?.detail],
              ['OCR Text Extraction', models?.ocr?.available, models?.ocr?.detail],
            ].map(([name, ok, detail]) => (
              <div key={name} className="rounded-xl border border-slate-100 bg-slate-50 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">{name}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      ok ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {ok ? 'Model Active' : 'Fallback Active'}
                  </span>
                </div>
                <p className="mt-1 text-slate-500">{detail}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
