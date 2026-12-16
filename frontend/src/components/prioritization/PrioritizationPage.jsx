import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  GripVertical,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';

const API_URL = 'http://localhost:8000/api/';
const HOURS_PER_POINT = 6;

const IMPACT_LABELS = { high: 'High', medium: 'Medium', low: 'Low' };
const STATUS_STYLES = {
  new: 'bg-blue-50 text-blue-700',
  under_review: 'bg-amber-50 text-amber-700',
  approved: 'bg-emerald-50 text-emerald-700',
  planned: 'bg-indigo-50 text-indigo-700',
  in_progress: 'bg-violet-50 text-violet-700',
};

const formatEffort = (points, unit) => {
  if (!points) return '—';
  return unit === 'sp' ? `${points} SP` : `${points * HOURS_PER_POINT} h`;
};

const formatDateTime = (iso) => {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const sortByRoi = (items) =>
  [...items].sort((a, b) => (b.roi ?? -1) - (a.roi ?? -1) || b.votes - a.votes);

export default function PrioritizationPage({ onBack }) {
  const { user, token } = useAuth();
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
  const canPlan = Boolean(user?.is_admin) || ['product_owner', 'scrum_master'].includes(user?.role);
  const canEstimate = canPlan || user?.role === 'developer';

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [view, setView] = useState('prio');
  const [unit, setUnit] = useState('sp');
  const [selectedId, setSelectedId] = useState(null);
  const [dragId, setDragId] = useState(null);

  const [saveError, setSaveError] = useState(null);
  const [savedNote, setSavedNote] = useState('');

  const [ai, setAi] = useState({ open: false, loading: false, data: null, error: '' });

  const [form, setForm] = useState({ impact: 'medium', story_points: '' });
  const [estimateMsg, setEstimateMsg] = useState({ type: '', text: '' });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch(`${API_URL}prioritization/`, { headers: authHeaders });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setItems(data.items);
      setSelectedId((current) => current ?? data.items[0]?.id ?? null);
    } catch {
      setLoadError('Could not load the prioritization list.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const selected = items.find((i) => i.id === selectedId) || null;

  // Preenche o formulário de estimativa quando muda o pedido selecionado
  useEffect(() => {
    setEstimateMsg({ type: '', text: '' });
    setForm({
      impact: selected?.impact || 'medium',
      story_points: selected?.story_points ? String(selected.story_points) : '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  // ---------- Guardar ordem (otimista; repõe a anterior se falhar) ----------
  const saveOrder = useCallback(
    async (newItems, previousItems) => {
      setItems(newItems);
      setSaveError(null);
      setSavedNote('');
      try {
        const res = await fetch(`${API_URL}prioritization/order/`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({ order: newItems.map((i) => i.id) }),
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        setItems(data.items);
        setSavedNote('Saved. The new order is stored.');
      } catch {
        setItems(previousItems);
        setSaveError({ retry: () => saveOrder(newItems, previousItems) });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [token]
  );

  const moveTo = (id, targetIndex) => {
    const from = items.findIndex((i) => i.id === id);
    const to = Math.max(0, Math.min(items.length - 1, targetIndex));
    if (from < 0 || from === to) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    saveOrder(next, items);
  };

  const handleDrop = (targetId) => {
    if (!dragId || dragId === targetId) {
      setDragId(null);
      return;
    }
    moveTo(dragId, items.findIndex((i) => i.id === targetId));
    setDragId(null);
  };

  // ---------- Estimativa ----------
  const saveEstimate = async () => {
    const points = parseInt(form.story_points, 10);
    if (!points || points < 1) {
      setEstimateMsg({ type: 'error', text: 'Enter the story points (1 or more).' });
      return;
    }
    try {
      const res = await fetch(`${API_URL}prioritization/${selected.id}/estimate/`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ impact: form.impact, story_points: points }),
      });
      if (!res.ok) throw new Error();
      const updated = await res.json();
      setItems((prev) => prev.map((i) => (i.id === updated.id ? { ...i, ...updated, position: i.position } : i)));
      setEstimateMsg({ type: 'ok', text: 'Estimate saved.' });
    } catch {
      setEstimateMsg({ type: 'error', text: 'Could not save the estimate.' });
    }
  };

  // ---------- Sugestão por IA ----------
  const toggleAi = async () => {
    if (ai.open) {
      setAi({ open: false, loading: false, data: null, error: '' });
      return;
    }
    setAi({ open: true, loading: true, data: null, error: '' });
    try {
      const res = await fetch(`${API_URL}prioritization/ai-suggestion/`, { headers: authHeaders });
      if (!res.ok) throw new Error();
      setAi({ open: true, loading: false, data: await res.json(), error: '' });
    } catch {
      setAi({ open: true, loading: false, data: null, error: 'Could not get suggestions.' });
    }
  };

  const applyAi = () => {
    const byId = new Map(items.map((i) => [i.id, i]));
    const next = ai.data.suggestion.map((s) => byId.get(s.id)).filter(Boolean);
    items.forEach((i) => {
      if (!next.includes(i)) next.push(i);
    });
    setAi({ open: false, loading: false, data: null, error: '' });
    saveOrder(next, items);
  };

  const isRoi = view === 'roi';
  const columns = isRoi
    ? 'grid-cols-[28px_64px_1.6fr_60px_80px_80px_70px_130px_84px]'
    : 'grid-cols-[28px_64px_1.6fr_60px_130px_84px]';

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => (onBack ? onBack() : (window.location.hash = 'prioritization'))}
        className="absolute -top-6 left-0 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft size={14} />
        <span>Back to Prioritization</span>
      </button>
      <div className="flex items-start justify-between mb-6">
        <div className="flex items-start gap-3">
          <div>
            <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">Prioritization -  Drag, AI order and ROI view</h1>
            <p className="text-sm text-slate-500">
              {canPlan
                ? 'Drag a row or type a position. Estimates and ROI are one click away.'
                : 'Only Product Owners and Scrum Masters can reorder. You can still see estimates and ROI.'}
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          className="bg-white border-slate-200 text-slate-700"
          onClick={toggleAi}
        >
          <Sparkles size={16} className="mr-2" /> See AI suggestions
        </Button>
      </div>

      {saveError && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <div className="flex items-start gap-2">
            <AlertCircle size={16} className="mt-0.5" />
            <div>
              <p className="font-semibold">Error saving new priority.</p>
              <p>Please check your connection. The previous order was restored.</p>
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" className="bg-white" onClick={saveError.retry}>
            <RefreshCw size={14} className="mr-1" /> Retry
          </Button>
        </div>
      )}
      {savedNote && !saveError && (
        <div
          role="status"
          className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-700"
        >
          <CheckCircle2 size={16} /> {savedNote}
        </div>
      )}

      {ai.open && (
        <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50/40 p-5">
          <h2 className="font-semibold text-slate-900 flex items-center gap-2">
            <Sparkles size={16} className="text-blue-600" /> AI suggested order
          </h2>
          {ai.loading && <p className="text-sm text-slate-500 mt-2">Analysing...</p>}
          {ai.error && <p className="text-sm text-red-600 mt-2">{ai.error}</p>}
          {ai.data && !ai.data.sufficient && (
            <div className="mt-2 text-sm text-slate-700">
              <p className="font-medium">Insufficient data</p>
              <p>
                Only {ai.data.estimated} request{ai.data.estimated === 1 ? ' has' : 's have'} an estimate; at
                least {ai.data.needed} are needed for accurate recommendations. Keep prioritizing manually
                and add estimates to feed the suggestion.
              </p>
            </div>
          )}
          {ai.data?.sufficient && (
            <>
              <p className="text-xs text-slate-500 mt-1">
                Based on votes, business impact and effort (impact ÷ effort).
              </p>
              <ol className="mt-3 space-y-1.5 text-sm">
                {ai.data.suggestion.map((s, index) => (
                  <li key={s.id} className="flex gap-3">
                    <span className="w-5 text-slate-500">{index + 1}</span>
                    <span className="font-medium text-slate-800">{s.title}</span>
                    <span className="text-slate-500">{s.why}</span>
                  </li>
                ))}
              </ol>
              {canPlan && (
                <div className="mt-4 flex gap-2">
                  <Button type="button" className="bg-blue-600 hover:bg-blue-700 text-white" onClick={applyAi}>
                    Apply AI order
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="bg-white"
                    onClick={() => setAi({ open: false, loading: false, data: null, error: '' })}
                  >
                    Dismiss
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-6 items-start">
        {/* ============ TABELA ============ */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-100">
            <div className="flex gap-1" role="tablist">
              {[
                ['prio', 'Priority order'],
                ['roi', 'Estimates & ROI'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={view === id}
                  onClick={() => setView(id)}
                  className={`px-3 py-1.5 text-sm font-medium rounded-md ${
                    view === id ? 'bg-blue-50 text-blue-700' : 'text-slate-500 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {isRoi && (
              <div className="flex items-center gap-2">
                <div className="flex rounded-md border border-slate-200 overflow-hidden text-sm">
                  {[
                    ['sp', 'Story points'],
                    ['h', 'Hours'],
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setUnit(id)}
                      className={`px-3 py-1 ${unit === id ? 'bg-blue-600 text-white' : 'bg-white text-slate-600'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {canPlan && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="bg-white"
                    onClick={() => saveOrder(sortByRoi(items), items)}
                  >
                    Sort by ROI ↓
                  </Button>
                )}
              </div>
            )}
          </div>

          <div
            className={`grid ${columns} gap-2 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-100`}
          >
            <span />
            <span>Pos.</span>
            <span>Request</span>
            <span>Votes</span>
            {isRoi && (
              <>
                <span>Impact</span>
                <span>Effort</span>
                <span>ROI ↓</span>
              </>
            )}
            <span>Status</span>
            <span />
          </div>

          {loading ? (
            <p className="p-8 text-center text-sm text-slate-500">Loading...</p>
          ) : loadError ? (
            <div className="p-8 text-center text-sm text-red-600">
              {loadError}{' '}
              <button type="button" className="underline" onClick={load}>
                Try again
              </button>
            </div>
          ) : items.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">No open feature requests to prioritize.</p>
          ) : (
            <ul>
              {items.map((item, index) => (
                <li
                  key={item.id}
                  draggable={canPlan}
                  onDragStart={() => setDragId(item.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleDrop(item.id);
                  }}
                  onDragEnd={() => setDragId(null)}
                  className={`grid ${columns} gap-2 items-center px-4 py-2.5 text-sm border-b border-slate-50 ${
                    selectedId === item.id ? 'bg-blue-50/60' : ''
                  } ${dragId === item.id ? 'opacity-40' : ''}`}
                >
                  <GripVertical size={16} className={canPlan ? 'text-slate-400 cursor-grab' : 'text-slate-200'} />
                  {canPlan ? (
                    <input
                      type="number"
                      min={1}
                      max={items.length}
                      aria-label={`Position of ${item.title}`}
                      defaultValue={index + 1}
                      key={`${item.id}-${index}`}
                      onBlur={(e) => {
                        const n = parseInt(e.target.value, 10);
                        if (!Number.isNaN(n) && n !== index + 1) moveTo(item.id, n - 1);
                        else e.target.value = index + 1;
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                      className="w-14 rounded border border-slate-200 px-2 py-1 text-sm"
                    />
                  ) : (
                    <span>{index + 1}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className="text-left font-medium text-slate-800 hover:text-blue-700 truncate"
                  >
                    {item.title}
                  </button>
                  <span>{item.votes}</span>
                  {isRoi && (
                    <>
                      <span>{item.impact ? IMPACT_LABELS[item.impact] : '—'}</span>
                      <span>{formatEffort(item.story_points, unit)}</span>
                      <span>{item.roi ?? '—'}</span>
                    </>
                  )}
                  <span>
                    <span
                      className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${
                        !isRoi || item.roi !== null
                          ? STATUS_STYLES[item.status] || 'bg-slate-100 text-slate-600'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {isRoi && item.roi === null ? 'Pending estimate' : item.status_display}
                    </span>
                  </span>
                  {canPlan ? (
                    <span className="flex gap-1 justify-end">
                      <button
                        type="button"
                        aria-label={`Move ${item.title} up`}
                        disabled={index === 0}
                        onClick={() => moveTo(item.id, index - 1)}
                        className="p-1 rounded hover:bg-slate-100 disabled:opacity-30"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${item.title} down`}
                        disabled={index === items.length - 1}
                        onClick={() => moveTo(item.id, index + 1)}
                        className="p-1 rounded hover:bg-slate-100 disabled:opacity-30"
                      >
                        <ArrowDown size={14} />
                      </button>
                    </span>
                  ) : (
                    <span />
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* ============ DETALHE DA ESTIMATIVA ============ */}
        <aside className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
          {selected ? (
            <>
              <h2 className="font-semibold text-slate-900">Estimate details</h2>
              <p className="text-sm text-slate-600 mt-1">{selected.title}</p>
              <dl className="mt-4 space-y-2 text-sm">
                {[
                  ['Business impact', selected.impact ? IMPACT_LABELS[selected.impact] : 'Pending estimate'],
                  ['Effort', formatEffort(selected.story_points, unit)],
                  ['Estimated by', selected.estimated_by || '—'],
                  ['Estimated on', formatDateTime(selected.estimated_at)],
                  [
                    'ROI',
                    selected.roi !== null ? `${selected.roi} (impact ÷ effort)` : 'Pending estimate',
                  ],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-3">
                    <dt className="text-slate-500">{label}</dt>
                    <dd className="font-medium text-slate-800 text-right">{value}</dd>
                  </div>
                ))}
              </dl>

              {canEstimate && (
                <div className="mt-5 border-t border-slate-100 pt-4 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    {selected.story_points ? 'Update estimate' : 'Add estimate'}
                  </h3>
                  <label className="block text-sm text-slate-700">
                    Business impact
                    <select
                      value={form.impact}
                      onChange={(e) => setForm({ ...form, impact: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </label>
                  <label className="block text-sm text-slate-700">
                    Story points
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={form.story_points}
                      onChange={(e) => setForm({ ...form, story_points: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                    />
                  </label>
                  {estimateMsg.text && (
                    <p
                      role="status"
                      className={`text-xs ${estimateMsg.type === 'error' ? 'text-red-600' : 'text-emerald-600'}`}
                    >
                      {estimateMsg.text}
                    </p>
                  )}
                  <Button
                    type="button"
                    className="w-full bg-blue-600 hover:bg-blue-700 text-white"
                    onClick={saveEstimate}
                  >
                    Save estimate
                  </Button>
                </div>
              )}
              <p className="mt-4 text-xs text-slate-400">
                Click a request name to see how and when it was estimated. 1 SP = {HOURS_PER_POINT} h.
              </p>
            </>
          ) : (
            <p className="text-sm text-slate-500">Select a request to see its estimate.</p>
          )}
        </aside>
      </div>
    </div>
  );
}