import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';

const API_URL = 'http://localhost:8000/api/prioritization/';
const CARD = 'rounded-xl border border-[#e9e9e4] bg-white';
const BLUE_BUTTON = 'rounded-lg bg-[#2b4fd6] text-sm font-semibold text-white hover:bg-[#2341b8]';

const IMPACT = { high: 'High', medium: 'Med', low: 'Low' };
// Altura de cada nível de impacto na matriz (% a contar do topo)
const IMPACT_Y = { high: 22, medium: 48, low: 78 };
const POINTS_SCALE = [1, 2, 3, 5, 8, 13, 21];

// O esforço vem dos story points da estimativa
const effortOf = (points) => (!points ? null : points <= 3 ? 'Low' : points <= 8 ? 'Med' : 'High');

const effortX = (points) => {
  const index = POINTS_SCALE.findIndex((value) => points <= value);
  return 10 + (index === -1 ? POINTS_SCALE.length - 1 : index) * (80 / (POINTS_SCALE.length - 1));
};

const STOP_WORDS = ['the', 'and', 'for', 'with', 'from', 'add', 'new', 'more', 'all'];
const words = (title) =>
  title
    .toLowerCase()
    .split(/[^a-z0-9à-ú]+/)
    .map((word) => word.replace(/s$/, ''))
    .filter((word) => word.length > 2 && !STOP_WORDS.includes(word));

// Pedidos parecidos: mesma categoria e pelo menos uma palavra igual no título
const findSimilar = (items) => {
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const shared = words(items[i].title).some((w) => words(items[j].title).includes(w));
      if (shared && items[i].category === items[j].category) return [items[j], items[i]];
    }
  }
  return null;
};

function Tag({ label, value }) {
  return (
    <span
      className={`rounded-full px-2.5 py-1 text-xs font-medium ${
        label === 'Impact' && value === 'High' ? 'bg-[#fdf0d5] text-[#8a5a00]' : 'bg-[#efefea] text-[#3f4147]'
      }`}
    >
      {label}:{value || '—'}
    </span>
  );
}

function ArrowButton({ label, symbol, disabled, onClick }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="h-9 w-9 rounded-lg border border-[#e2e2dc] bg-white text-[10px] text-[#17181c] hover:bg-slate-50 disabled:opacity-30"
    >
      {symbol}
    </button>
  );
}

function Matrix({ items }) {
  const used = {};
  const dots = items
    .map((item, index) => ({ ...item, rank: index + 1 }))
    .filter((item) => item.impact && item.story_points)
    .map((item) => {
      // Pontos iguais ficam lado a lado em vez de sobrepostos
      const key = `${item.impact}-${effortOf(item.story_points)}-${effortX(item.story_points)}`;
      used[key] = (used[key] || 0) + 1;
      return { ...item, shift: (used[key] - 1) * 30 };
    });

  return (
    <section className={`${CARD} p-5`}>
      <h2 className="text-base font-semibold text-[#17181c]">Impact / effort matrix</h2>
      <div className="mt-4 flex gap-2">
        <div className="flex w-[62px] shrink-0 flex-col justify-between py-1 text-[11px] text-slate-500">
          <span>High impact</span>
          <span>Low impact</span>
        </div>
        <div className="relative h-[264px] flex-1">
          <div className="grid h-full grid-cols-2 grid-rows-2 gap-1">
            {['Quick wins', 'Major projects', 'Fill-ins', 'Reconsider'].map((name) => (
              <div key={name} className="rounded-lg bg-[#f6f6f3] p-2.5 text-xs text-[#3f4147]">{name}</div>
            ))}
          </div>
          {dots.map((dot) => (
            <span
              key={dot.id}
              title={dot.title}
              style={{ left: `calc(${effortX(dot.story_points)}% + ${dot.shift}px)`, top: `${IMPACT_Y[dot.impact]}%` }}
              className="absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[#2b4fd6] text-xs font-semibold text-white"
            >
              {dot.rank}
            </span>
          ))}
        </div>
      </div>
      <div className="ml-[70px] mt-2 flex justify-between text-[11px] text-slate-500">
        <span>← Low effort</span>
        <span>High effort →</span>
      </div>
      {dots.length < items.length && (
        <p className="mt-2 text-xs text-slate-500">{items.length - dots.length} without estimate (not shown).</p>
      )}
    </section>
  );
}

export default function PrioritizationBoard({ onOpenAdvanced = () => {} }) {
  const { user, token } = useAuth();
  const canPlan = Boolean(user?.is_admin) || ['product_owner', 'scrum_master'].includes(user?.role);

  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState([]);
  const [best, setBest] = useState(null); // primeiro pedido da ordem sugerida
  const [dismissed, setDismissed] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const call = async (path = '', method = 'GET', body) => {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || 'Não foi possível completar a operação.');
    return data;
  };

  const loadSuggestion = () =>
    call('ai-suggestion/')
      .then((data) => setBest(data.sufficient ? data.suggestion[0] : null))
      .catch(() => setBest(null));

  useEffect(() => {
    call()
      .then((data) => setItems(data.items))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
    loadSuggestion();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Faz um pedido que devolve a lista atualizada
  const run = async (path, method, body, message) => {
    setBusy(true);
    setError('');
    setNote('');
    try {
      const data = await call(path, method, body);
      setItems(data.items);
      setNote(message);
      await loadSuggestion();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const moveTo = (from, to) => {
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    return run('order/', 'PUT', { order: next.map((item) => item.id) }, 'Order saved.');
  };

  const sendToBacklog = async () => {
    const ok = await run('backlog/', 'POST', { ids: selected }, 'Sent to the backlog.');
    if (ok) setSelected([]);
  };

  const toggle = (id) =>
    setSelected((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));

  // ---------- Sugestões ----------
  const suggestions = [];
  const bestIndex = best ? items.findIndex((item) => item.id === best.id) : -1;
  if (bestIndex > 0) {
    suggestions.push({
      key: `move-${best.id}`,
      text: <>Move <b>{items[bestIndex].title}</b> up to #1</>,
      reason: best.why,
      accept: () => moveTo(bestIndex, 0),
    });
  }
  const similar = findSimilar(items);
  if (similar) {
    const [source, target] = similar;
    suggestions.push({
      key: `merge-${source.id}-${target.id}`,
      text: <>Merge <b>{source.title}</b> into <b>{target.title}</b></>,
      reason: 'similar scope.',
      accept: () => {
        const question = `"${source.title}" passa a Rejected e os votos vão para "${target.title}". Continuar?`;
        if (window.confirm(question)) {
          setSelected((current) => current.filter((id) => id !== source.id));
          run('merge/', 'POST', { source: source.id, target: target.id }, 'Requests merged.');
        }
      },
    });
  }
  const visible = suggestions.filter((s) => !dismissed.includes(s.key));

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">Prioritization</h1>
          <p className="text-sm text-slate-500">
            Reorder with the arrows, tick what is ready and send it to the backlog.
          </p>
          <button
            type="button"
            onClick={onOpenAdvanced}
            className="mt-2 inline-flex h-7 items-center rounded-full bg-[#e8ecfb] px-3 text-sm font-medium text-[#1f3ba8] hover:bg-[#dbe2f9]"
          >
            Drag, AI order and ROI view →
          </button>
        </div>
        <button
          type="button"
          disabled={!canPlan || busy || selected.length === 0}
          onClick={sendToBacklog}
          className={`${BLUE_BUTTON} h-11 px-5 disabled:bg-[#9db0ee]`}
        >
          Send selected to backlog ( {selected.length} )
        </button>
      </div>

      {error && (
        <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      )}
      {note && (
        <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-700">{note}</p>
      )}

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_318px]">
        <section className={`${CARD} p-5`}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[#17181c]">Ranked requests</h2>
            <span className="text-xs text-slate-500">Rank · Request · Votes · Impact · Effort</span>
          </div>
          {loading ? (
            <p className="text-sm text-slate-500">Loading...</p>
          ) : items.length === 0 ? (
            <p className="text-sm text-slate-500">No open feature requests to prioritize.</p>
          ) : (
            <ol className="space-y-2.5">
              {items.map((item, index) => (
                <li key={item.id} className="rounded-xl border border-[#e9e9e4] px-4 py-3.5">
                  <div className="flex items-center gap-4">
                    <input
                      type="checkbox"
                      aria-label={`Select ${item.title}`}
                      checked={selected.includes(item.id)}
                      disabled={!canPlan || item.in_backlog}
                      onChange={() => toggle(item.id)}
                      className="h-[18px] w-[18px] shrink-0"
                    />
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#e8ecfb] text-sm font-semibold text-[#1d2f8f]">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#17181c]">{item.title}</p>
                      <p className="text-xs text-slate-500">
                        {item.category_label}
                        {item.in_backlog && <span className="ml-2 text-[#2b4fd6]">· In backlog</span>}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm text-slate-600">▲ {item.votes}</span>
                    <Tag label="Impact" value={IMPACT[item.impact]} />
                    <Tag label="Effort" value={effortOf(item.story_points)} />
                  </div>
                  <div className="mt-3 flex gap-2">
                    <ArrowButton
                      label={`Move ${item.title} up`}
                      symbol="▲"
                      disabled={!canPlan || busy || index === 0}
                      onClick={() => moveTo(index, index - 1)}
                    />
                    <ArrowButton
                      label={`Move ${item.title} down`}
                      symbol="▼"
                      disabled={!canPlan || busy || index === items.length - 1}
                      onClick={() => moveTo(index, index + 1)}
                    />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        <div className="space-y-5">
          <Matrix items={items} />
          <section className={`${CARD} p-5`}>
            <h2 className="text-base font-semibold text-[#17181c]">AI-assisted suggestions</h2>
            {visible.length === 0 && <p className="mt-3 text-sm text-slate-500">No suggestions right now.</p>}
            {visible.map((s) => (
              <div key={s.key} className="mt-3 rounded-xl border border-[#e9e9e4] p-3.5">
                <p className="text-sm text-[#17181c]">{s.text}</p>
                <p className="text-xs text-slate-500">Reason: {s.reason}</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" disabled={!canPlan || busy} onClick={s.accept} className={`${BLUE_BUTTON} h-9 px-3.5 disabled:opacity-40`}>
                    Accept
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissed((current) => [...current, s.key])}
                    className="h-9 rounded-lg border border-[#e2e2dc] px-3.5 text-sm font-medium text-[#17181c] hover:bg-slate-50"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
