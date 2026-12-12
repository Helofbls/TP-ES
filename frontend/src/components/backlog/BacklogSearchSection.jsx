import React, { useCallback, useEffect, useState } from 'react';
import { BookmarkPlus, Search, Star, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';

const API_BASE_URL = 'http://localhost:8000/api';

const STATUS_OPTIONS = [
  { value: '', label: 'Status: any' },
  { value: 'new', label: 'New' },
  { value: 'under_review', label: 'Under review' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'planned', label: 'Planned' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
];

const CATEGORY_OPTIONS = [
  { value: '', label: 'Category: any' },
  { value: 'feature', label: 'New Feature' },
  { value: 'bug', label: 'Bug / Error' },
  { value: 'enhancement', label: 'Enhancement' },
  { value: 'ui_ux', label: 'UI / UX' },
  { value: 'reporting', label: 'Reporting' },
  { value: 'integration', label: 'Integration' },
  { value: 'performance', label: 'Performance' },
  { value: 'other', label: 'Other' },
];

const STATUS_BADGE = {
  new: 'bg-slate-100 text-slate-700',
  under_review: 'bg-amber-100 text-amber-800',
  approved: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-red-100 text-red-800',
  planned: 'bg-sky-100 text-sky-800',
  in_progress: 'bg-indigo-100 text-indigo-800',
  completed: 'bg-teal-100 text-teal-800',
};

export default function BacklogSearchSection() {
  const { token } = useAuth();

  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [selectedTags, setSelectedTags] = useState([]);
  const [operator, setOperator] = useState('AND');

  const [results, setResults] = useState([]);
  const [availableTags, setAvailableTags] = useState(['critical', 'reports', 'export', 'auth', 'a11y']);
  const [savedViews, setSavedViews] = useState([]);
  const [activeViewId, setActiveViewId] = useState(null);
  const [loading, setLoading] = useState(false);

  const [showSaveForm, setShowSaveForm] = useState(false);
  const [viewName, setViewName] = useState('');
  const [isQuickFilter, setIsQuickFilter] = useState(false);

  const fetchSavedViews = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE_URL}/saved-views/`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setSavedViews(Array.isArray(data) ? data : data.results || []);
      }
    } catch (err) {
      console.error('Erro ao carregar vistas guardadas:', err);
    }
  }, [token]);

  const fetchResults = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (status) params.set('status', status);
      if (category) params.set('category', category);
      if (selectedTags.length > 0) params.set('tags', selectedTags.join(','));
      params.set('operator', operator);

      const res = await fetch(`${API_BASE_URL}/backlog/search/?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setResults(data.results || []);
        if (data.available_tags?.length) {
          setAvailableTags(data.available_tags);
        }
      }
    } catch (err) {
      console.error('Erro na pesquisa do backlog:', err);
    } finally {
      setLoading(false);
    }
  }, [token, query, status, category, selectedTags, operator]);

  useEffect(() => {
    fetchSavedViews();
  }, [fetchSavedViews]);

  useEffect(() => {
    fetchResults();
  }, [fetchResults]);

  const toggleTag = (tag) => {
    setActiveViewId(null);
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    );
  };

  const handleClearAll = () => {
    setQuery('');
    setStatus('');
    setCategory('');
    setSelectedTags([]);
    setOperator('AND');
    setActiveViewId(null);
  };

  const applySavedView = (view) => {
    setActiveViewId(view.id);
    setQuery(view.query || '');
    setStatus(view.status || '');
    setCategory(view.category || '');
    setOperator(view.operator || 'AND');
    const parsed = (view.tags || '')
      .split(',')
      .map((t) => t.trim().replace(/^#/, '').toLowerCase())
      .filter(Boolean);
    setSelectedTags(parsed);
  };

  const handleSaveSearch = async (e) => {
    e.preventDefault();
    if (!viewName.trim()) return;
    try {
      const res = await fetch(`${API_BASE_URL}/saved-views/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: viewName.trim(),
          query,
          status,
          category,
          tags: selectedTags.join(','),
          operator,
          is_quick_filter: isQuickFilter,
        }),
      });
      if (res.ok) {
        const created = await res.json();
        setSavedViews((prev) => [...prev, created]);
        setActiveViewId(created.id);
        setViewName('');
        setIsQuickFilter(false);
        setShowSaveForm(false);
      }
    } catch (err) {
      console.error('Erro ao guardar vista:', err);
    }
  };

  const handleDeleteView = async (e, id) => {
    e.stopPropagation();
    try {
      const res = await fetch(`${API_BASE_URL}/saved-views/${id}/`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setSavedViews((prev) => prev.filter((v) => v.id !== id));
        if (activeViewId === id) setActiveViewId(null);
      }
    } catch (err) {
      console.error('Erro ao apagar vista:', err);
    }
  };

  return (
    <div className="space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900">Backlog search & filters</h1>
            {['UC-PO-13', 'UC-DEV-01'].map((code) => (
              <span
                key={code}
                className="px-2 py-0.5 text-xs font-semibold rounded bg-blue-50 text-blue-700 border border-blue-100"
              >
                {code}
              </span>
            ))}
          </div>
          <p className="text-sm text-slate-500 mt-1">Combine filters, keep the ones you reuse.</p>
        </div>

        <Button
          variant="outline"
          className="bg-white gap-2"
          onClick={() => setShowSaveForm((prev) => !prev)}
        >
          <BookmarkPlus size={16} /> Save search
        </Button>
      </div>

      {/* Formulário inline para guardar pesquisa */}
      {showSaveForm && (
        <form
          onSubmit={handleSaveSearch}
          className="bg-white border border-blue-200 rounded-xl p-4 flex flex-wrap items-center gap-3 shadow-sm"
        >
          <input
            type="text"
            value={viewName}
            onChange={(e) => setViewName(e.target.value)}
            placeholder="View name (e.g. High priority bugs)"
            className="flex-1 min-w-[220px] h-9 rounded-md border border-slate-200 px-3 text-sm"
            required
          />
          <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={isQuickFilter}
              onChange={(e) => setIsQuickFilter(e.target.checked)}
              className="rounded border-slate-300"
            />
            Quick filter badge
          </label>
          <Button type="submit" size="sm">
            Save view
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setShowSaveForm(false)}>
            Cancel
          </Button>
        </form>
      )}

      {/* Barra de pesquisa e filtros */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setActiveViewId(null);
              setQuery(e.target.value);
            }}
            placeholder="Search title, description, #tag"
            className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
          />
        </div>

        <select
          value={status}
          onChange={(e) => {
            setActiveViewId(null);
            setStatus(e.target.value);
          }}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800"
        >
          {STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          value={category}
          onChange={(e) => {
            setActiveViewId(null);
            setCategory(e.target.value);
          }}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800"
        >
          {CATEGORY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        {/* Botão AND / OR */}
        <div className="inline-flex rounded-lg border border-slate-200 bg-white overflow-hidden">
          {['AND', 'OR'].map((op) => (
            <button
              key={op}
              type="button"
              onClick={() => {
                setActiveViewId(null);
                setOperator(op);
              }}
              className={`px-3.5 h-10 text-xs font-semibold transition-colors ${
                operator === op
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {op}
            </button>
          ))}
        </div>

        <span className="ml-auto text-xs px-3 py-1.5 rounded-full bg-slate-100 text-slate-500">
          {loading ? 'Updating...' : 'Results update in < 2 s'}
        </span>
      </div>

      {/* Linha de Tags */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-slate-500 mr-1">Tags:</span>
        {availableTags.map((tag) => {
          const active = selectedTags.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              onClick={() => toggleTag(tag)}
              className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                active
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
              }`}
            >
              #{tag}
            </button>
          );
        })}
        <button
          type="button"
          onClick={handleClearAll}
          className="ml-2 px-3 py-1 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
        >
          Clear all
        </button>
      </div>

      {/* Conteúdo principal: Saved views à esquerda + Resultados à direita */}
      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 items-start">
        {/* Painel Saved views */}
        <aside className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <h2 className="text-sm font-bold text-slate-900 px-1 pb-1">Saved views</h2>

          <div className="divide-y divide-slate-100">
            {savedViews.map((view) => {
              const isSelected = activeViewId === view.id;
              return (
                <div
                  key={view.id}
                  onClick={() => applySavedView(view)}
                  className={`group flex items-center justify-between gap-2 py-2.5 px-2 rounded-lg cursor-pointer transition-colors ${
                    isSelected ? 'bg-blue-50 text-blue-700' : 'hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Star
                      size={13}
                      className={
                        isSelected
                          ? 'fill-blue-600 text-blue-600 shrink-0'
                          : 'fill-slate-700 text-slate-700 shrink-0'
                      }
                    />
                    <span className="text-xs font-semibold truncate">{view.name}</span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {view.is_quick_filter && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-900 text-white">
                        Quick filter
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => handleDeleteView(e, view.id)}
                      title="Delete saved view"
                      className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-600 p-0.5"
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <p className="text-xs text-slate-400 pt-2 px-1">One click applies a saved view.</p>
        </aside>

        {/* Lista de Resultados */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-600">
              {results.length} {results.length === 1 ? 'result' : 'results'}
            </p>

            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
              <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800">Under review</span>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Approved</span>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800">In progress</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
            {results.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                No backlog items match the selected filters.
              </div>
            ) : (
              results.map((item) => (
                <div
                  key={item.id}
                  className="grid grid-cols-1 sm:grid-cols-[1.6fr_0.9fr_1fr_1fr] items-center gap-3 px-5 py-3.5 hover:bg-slate-50 transition-colors"
                >
                  <span className="text-sm font-semibold text-slate-900 truncate">{item.title}</span>

                  <span className="text-xs text-slate-500">{item.category_label}</span>

                  <div>
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-medium ${
                        STATUS_BADGE[item.status] || 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {item.status_label}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5 sm:justify-end">
                    {item.tags.length > 0 ? (
                      item.tags.map((tag) => (
                        <span key={tag} className="text-xs text-slate-400">
                          #{tag}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-slate-300">—</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}