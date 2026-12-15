import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';

const API_DASHBOARD_URL = 'http://localhost:8000/api/dashboard/';
const CHART_HEIGHT = 170; // altura da barra maior, em píxeis

// Os mesmos módulos que existem no backend (FeatureRequest.PRODUCT_CHOICES)
const PRODUCTS = [
  { value: 'all', label: 'All products' },
  { value: 'auth', label: 'Authentication & Users' },
  { value: 'dashboard', label: 'Dashboard & Core' },
  { value: 'reports', label: 'Reports & Analytics' },
  { value: 'settings', label: 'System Settings' },
  { value: 'integrations', label: 'Integrations' },
  { value: 'other', label: 'Other Module' },
];

const PERIODS = [7, 30, 90];

// Acima deste valor (em %) a equipa aparece a laranja
const OVERLOAD_LIMIT = 75;

const CARD = 'rounded-xl border border-[#e9e9e4] bg-white';

function Panel({ title, children }) {
  return (
    <section className={`${CARD} p-5`}>
      <h2 className="text-base font-semibold text-[#17181c]">{title}</h2>
      {children}
    </section>
  );
}

function BarChart({ bars, emptyText }) {
  if (bars.length === 0) return <Empty>{emptyText}</Empty>;
  const max = Math.max(1, ...bars.map((bar) => bar.value));
  return (
    <div className={`mt-4 flex items-end ${bars.length > 8 ? 'gap-1.5' : 'gap-3.5'}`}>
      {bars.map((bar) => (
        <div key={bar.key} className="flex min-w-0 flex-1 flex-col items-center" title={`${bar.label}: ${bar.value}`}>
          <span className="mb-1 text-xs font-medium text-[#17181c]">{bar.value}</span>
          <div className="flex h-[170px] w-full items-end border-b border-[#e9e9e4]">
            <div
              style={{ height: Math.round((bar.value / max) * CHART_HEIGHT) }}
              className={`w-full rounded-t ${
                bar.planned
                  ? 'border border-dashed border-slate-300'
                  : bar.muted
                  ? 'bg-[#9db0ee]'
                  : 'bg-[#2b4fd6]'
              }`}
            />
          </div>
          <span className="mt-3 w-full truncate text-center text-xs text-slate-500">{bar.label}</span>
        </div>
      ))}
    </div>
  );
}

function Empty({ children }) {
  return <p className="mt-4 text-sm text-slate-500">{children}</p>;
}

function ProgressRows({ rows, highlightAbove, emptyText }) {
  if (rows.length === 0) return <Empty>{emptyText}</Empty>;
  return (
    <ul className="mt-4 space-y-4">
      {rows.map((row) => (
        <li key={row.key} className="flex items-center gap-4 text-sm">
          <span className="w-24 shrink-0 truncate text-[#17181c]" title={row.label}>{row.label}</span>
          <div
            role="progressbar"
            aria-label={row.label}
            aria-valuenow={row.value ?? 0}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-3 flex-1 overflow-hidden rounded-full bg-[#efefea]"
          >
            <div
              style={{ width: `${Math.min(row.value ?? 0, 100)}%` }}
              className={`h-full rounded-full ${
                highlightAbove && row.value > highlightAbove ? 'bg-[#d9822b]' : 'bg-[#2b4fd6]'
              }`}
            />
          </div>
          <span className="w-20 shrink-0 text-right text-slate-500">
            {row.value === null ? 'No sprint' : `${row.value}%`}
          </span>
        </li>
      ))}
    </ul>
  );
}

const days = (value) => (value === null || value === undefined ? '—' : `${value} d`);

export default function DashboardPage({ onOpenAnalytics }) {
  const { token } = useAuth();
  const [product, setProduct] = useState('all');
  const [period, setPeriod] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  // Volta a pedir os números sempre que mudam os filtros
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const res = await fetch(`${API_DASHBOARD_URL}?period=${period}&product=${product}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok) throw new Error();
        setData(await res.json());
        setError('');
      } catch (err) {
        if (err.name === 'AbortError') return;
        setData(null);
        setError('Não foi possível carregar o dashboard. Confirma que o backend está a correr e volta a entrar.');
      }
    };
    load();
    return () => controller.abort();
  }, [token, period, product]);

  const stats = [
    { label: 'Submitted requests', value: data?.submitted ?? '…' },
    { label: 'Approved / Rejected', value: data?.approved ?? '…', secondary: data?.rejected ?? '…' },
    { label: 'Lead time (avg)', value: data ? days(data.lead_time) : '…' },
    { label: 'Cycle time (avg)', value: data ? days(data.cycle_time) : '…' },
  ];
  const releases = data?.releases ?? [];

  return (
    <div className="space-y-4">
      {/* Título e filtros */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">Dashboard</h1>
          <p className="text-sm text-slate-500">Requests, delivery and team load at a glance.</p>
          <button type="button" 
          onClick={onOpenAnalytics} 
          className="mt-2 inline-flex h-7 items-center rounded-full bg-[#e8ecfb] px-3 text-sm font-medium text-[#1f3ba8] hover:bg-[#dbe2f9]">
            Analytics: pie, lead time, cycle time →
          </button>
        </div>

        <div className="flex gap-3">
          <select
            aria-label="Product"
            value={product}
            onChange={(e) => setProduct(e.target.value)}
            className="h-11 w-[122px] rounded-lg border border-[#e2e2dc] bg-white px-3 text-sm text-[#17181c]"
          >
            {PRODUCTS.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>

          <div className="flex h-11 overflow-hidden rounded-lg border border-[#e2e2dc] bg-white">
            {PERIODS.map((days) => (
              <button
                key={days}
                type="button"
                aria-pressed={period === days}
                onClick={() => setPeriod(days)}
                className={`w-[78px] text-sm ${
                  period === days
                    ? 'rounded-md bg-[#2b4fd6] font-semibold text-white'
                    : 'text-[#17181c] hover:bg-slate-50'
                }`}
              >
                {days} days
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      )}

      {/* Indicadores */}
      <div className="grid grid-cols-2 gap-4 pt-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className={`${CARD} h-[102px] px-5 py-5`}>
            <p className="text-xs text-slate-600">{stat.label}</p>
            <p className="mt-2 text-[30px] font-semibold leading-9 text-[#17181c]">
              {stat.value}
              {stat.secondary !== undefined && (
                <>
                  <span className="font-normal text-slate-400"> / </span>
                  {stat.secondary}
                </>
              )}
            </p>
          </div>
        ))}
      </div>

      {/* Gráficos */}
      <div className="grid gap-4 pt-2 lg:grid-cols-2">
        <Panel title="Requests submitted">
          <BarChart
            bars={(data?.requests_chart ?? []).map((b) => ({ key: b.label, label: b.label, value: b.value }))}
            emptyText="A carregar..."
          />
        </Panel>
        <Panel title="Features per release">
          <BarChart
            bars={releases.map((rel) => ({
              key: rel.id,
              label: rel.status === 'planned' ? `${rel.version} planned` : rel.version,
              value: rel.features,
              muted: rel.status === 'released',
              planned: rel.status === 'planned',
            }))}
            emptyText="Ainda não há releases."
          />
        </Panel>
      </div>

      {/* Carga das equipas e roadmap */}
      <div className="grid gap-4 pt-2 lg:grid-cols-2">
        <Panel title="Team workload">
          <ProgressRows
            rows={(data?.workload ?? []).map((t) => ({ key: t.id, label: t.name, value: t.value }))}
            highlightAbove={OVERLOAD_LIMIT}
            emptyText="Ainda não há equipas."
          />
        </Panel>
        <Panel title="Roadmap progress">
          <ProgressRows
            rows={releases.map((rel) => ({ key: rel.id, label: rel.name, value: rel.progress }))}
            emptyText="Ainda não há releases."
          />
        </Panel>
      </div>
    </div>
  );
}
