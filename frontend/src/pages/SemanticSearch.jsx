import React, { useState } from 'react';
import {
  Search,
  Sparkles,
  Loader2,
  Layers,
  Eye,
  SlidersHorizontal,
  Info,
  SearchX,
} from 'lucide-react';
import { api } from '../api/client';

const EXAMPLE_QUERIES = [
  'A bicycle near the beach',
  'People standing near a building',
  'A dog playing in the garden',
  'Red car parked on the road',
  'People celebrating a birthday',
  'Photographs containing flowers',
];

export default function SemanticSearch({ onSelectImage, onNavigateDuplicates }) {
  const [query, setQuery] = useState('');
  const [suppressDuplicates, setSuppressDuplicates] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [searchResponse, setSearchResponse] = useState(null);

  const runSearch = async (qText) => {
    const clean = (qText ?? query).trim();
    if (!clean) return;
    setQuery(clean);
    setLoading(true);
    setError(null);
    try {
      const data = await api.semanticSearch({
        query: clean,
        topK: 24,
        suppressDuplicates,
      });
      setSearchResponse(data);
    } catch (err) {
      setError(err.message || 'Semantic search failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    runSearch(query);
  };

  const results = searchResponse?.results || [];

  return (
    <div className="space-y-6">
      {/* Search Hero Box */}
      <div className="rounded-2xl border border-brand-100 bg-white p-6 shadow-card">
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
              <Sparkles className="h-5 w-5 text-brand-600" />
              Natural-Language Semantic Image Search
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Retrieves photographs by visual meaning using CLIP image-text embeddings, FAISS vector search,
              caption/object re-ranking, and duplicate cluster suppression.
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700">
            <SlidersHorizontal className="h-3.5 w-3.5 text-brand-600" />
            <input
              type="checkbox"
              checked={suppressDuplicates}
              onChange={(e) => setSuppressDuplicates(e.target.checked)}
              className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            Suppress redundant duplicates
          </label>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Describe what you are looking for, e.g. "A bicycle near the beach"...'
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3.5 pl-11 pr-4 text-sm text-slate-900 outline-none transition focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-500/10"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="gradient-accent inline-flex items-center justify-center gap-2 rounded-xl px-6 py-3.5 text-sm font-semibold text-white shadow-glow transition hover:opacity-95 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            {loading ? 'Searching...' : 'Search'}
          </button>
        </form>

        {/* Example Suggestions */}
        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Example Natural-Language Queries
          </p>
          <div className="flex flex-wrap gap-2">
            {EXAMPLE_QUERIES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => runSearch(ex)}
                className="rounded-full border border-brand-200/80 bg-brand-50/50 px-3.5 py-1.5 text-xs font-medium text-brand-700 transition hover:border-brand-400 hover:bg-brand-100/70"
              >
                {ex}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>
      )}

      {/* Loading Animation */}
      {loading && (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-16 shadow-card">
          <div className="gradient-accent flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-glow">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
          <p className="mt-4 text-sm font-semibold text-slate-800">Encoding query &amp; querying FAISS index...</p>
          <p className="mt-1 text-xs text-slate-400">Ranking candidates by CLIP similarity, tags, and image quality</p>
        </div>
      )}

      {/* Search Results */}
      {!loading && searchResponse && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-4 py-3 text-xs">
            <div className="flex items-center gap-2 text-slate-700">
              <Info className="h-4 w-4 text-azure-600" />
              <span>
                Showing <strong className="text-slate-900">{results.length}</strong> ranked result(s) for{' '}
                <strong className="text-brand-700">&ldquo;{searchResponse.query}&rdquo;</strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-2.5 py-1 font-semibold ${
                  searchResponse.clip_used
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-amber-50 text-amber-700'
                }`}
              >
                Engine: {searchResponse.search_mode}
              </span>
            </div>
          </div>

          {results.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center">
              <SearchX className="mx-auto h-11 w-11 text-slate-300" />
              <h3 className="mt-3 text-base font-bold text-slate-800">No matching photographs found</h3>
              <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
                No gallery images exceeded the semantic similarity threshold for &ldquo;{searchResponse.query}&rdquo;.
                Try another natural-language description or upload matching photographs in My Gallery.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {results.map((item, rank) => (
                <div
                  key={item.id}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card transition hover:-translate-y-0.5 hover:border-brand-300"
                >
                  <div className="relative aspect-[4/3] overflow-hidden bg-slate-100">
                    <img
                      src={item.thumbnail_url}
                      alt={item.filename}
                      onClick={() => onSelectImage(item)}
                      className="h-full w-full cursor-pointer object-cover transition duration-300 group-hover:scale-105"
                    />
                    <span className="absolute left-3 top-3 rounded-full bg-slate-900/80 px-2.5 py-1 text-xs font-bold text-white backdrop-blur">
                      #{rank + 1}
                    </span>
                    <span className="gradient-accent absolute right-3 top-3 rounded-full px-3 py-1 text-xs font-bold text-white shadow">
                      {item.relevance_score}% Match
                    </span>
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h4
                          onClick={() => onSelectImage(item)}
                          className="cursor-pointer truncate text-sm font-bold text-slate-900 hover:text-brand-600"
                        >
                          {item.filename}
                        </h4>
                        <button
                          onClick={() => onSelectImage(item)}
                          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-600"
                          title="Inspect image"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                      </div>

                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.caption}</p>

                      {item.detected_objects?.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1">
                          {item.detected_objects.slice(0, 4).map((obj, idx) => (
                            <span
                              key={idx}
                              className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600"
                            >
                              {obj.label}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-[11px]">
                      <div className="flex items-center justify-between text-slate-500">
                        <span>
                          {item.clip_similarity != null
                            ? `CLIP cosine: ${item.clip_similarity}`
                            : `Keyword match: ${item.text_rerank_percent}%`}
                        </span>
                        <span className="font-semibold text-emerald-600">Quality: {item.quality_score}/100</span>
                      </div>

                      {item.suppressed_count > 0 && (
                        <button
                          onClick={onNavigateDuplicates}
                          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand-50 px-2.5 py-1.5 text-[11px] font-semibold text-brand-700 hover:bg-brand-100"
                        >
                          <Layers className="h-3.5 w-3.5" />
                          {item.suppressed_count} redundant version(s) suppressed — Inspect Cluster
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
