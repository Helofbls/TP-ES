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

export default function DashboardPage() {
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
          <button type="button" className="ml-3 mt-2 text-sm font-medium text-[#17181c] hover:text-[#2b4fd6]">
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
import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from 'components/ui/button';
import { useAuth } from '../../context/AuthContext';

export default function DashboardPage() {
  const auth = useAuth();
  const [period, setPeriod] = useState('last_quarter');
  const [member, setMember] = useState('everyone');
  const [activeTab, setActiveTab] = useState('inbound');
  const [data, setData] = useState(null);
  const [selectedPoint, setSelectedPoint] = useState(0);
  const [loading, setLoading] = useState(true);

  // Estados do separador 2 (Requirements quality)
  const [selectedSlice, setSelectedSlice] = useState(null);

  // Estados do separador 3 (Flow)
  const [excludeWeekends, setExcludeWeekends] = useState(true);
  const [selectedTaskType, setSelectedTaskType] = useState(null);
  const [zoomPct, setZoomPct] = useState(100);
  const [hoveredTask, setHoveredTask] = useState(null);

  useEffect(() => {
    const fetchAnalytics = async () => {
      setLoading(true);
      try {
        const token =
          auth?.token ||
          auth?.accessToken ||
          localStorage.getItem('access_token') ||
          localStorage.getItem('access') ||
          localStorage.getItem('token');

        const res = await fetch(
          `http://127.0.0.1:8000/api/dashboard/analytics/?period=${period}&member=${member}`,
          {
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
          }
        );

        if (res.ok) {
          const json = await res.json();
          setData(json);
          setSelectedPoint(0);
          setSelectedSlice(null);
          setSelectedTaskType(null);
          setHoveredTask(null);
        } else {
          console.error('Erro na resposta da API:', res.status);
        }
      } catch (err) {
        console.error('Erro ao carregar dashboard:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchAnalytics();
  }, [period, member, auth]);

  const series = data?.inbound?.series || [];
  const maxVal = Math.max(...series.map((s) => s.count), 1);

  const handleExportCsv = () => {
    if (!data) return;
    const rows = [
      ['Week', 'Date', 'Requests Submitted'],
      ...series.map((item) => [item.label, item.date, item.count]),
    ];
    const csvContent =
      'data:text/csv;charset=utf-8,' + rows.map((e) => e.join(',')).join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', `roadly_analytics_${period}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Dados do gráfico circular (Requirements quality)
  const approvedCount = data?.quality?.approved_count ?? 0;
  const rejectedCount = data?.quality?.rejected_count ?? 0;
  const approvedPct = data?.quality?.approved_pct ?? 0;
  const rejectedPct = data?.quality?.rejected_pct ?? 0;
  const decidedTotal = approvedCount + rejectedCount;

  const sliceRequests =
    selectedSlice === 'approved'
      ? data?.quality?.approved_requests || []
      : selectedSlice === 'rejected'
      ? data?.quality?.rejected_requests || []
      : [];

  // Dados do separador Flow
  const taskTypes = data?.flow?.by_task_type || [];
  const maxLeadDays = Math.max(
    ...taskTypes.map((t) => (excludeWeekends ? t.avg_business_days : t.avg_days)),
    1
  );
  const selectedTypeObj = taskTypes.find((t) => t.key === selectedTaskType);

  const cycleTasks = data?.flow?.tasks || [];
  const avgCycleDays = data?.flow?.avg_cycle_time_days ?? 0;
  const rawMaxCycle = Math.max(...cycleTasks.map((t) => t.cycle_days), avgCycleDays * 1.5, 1);
  const scaledMaxCycle = rawMaxCycle / (zoomPct / 100);

  const renderPieSvg = () => {
    if (decidedTotal === 0) {
      return (
        <svg viewBox="0 0 120 120" className="w-36 h-36 shrink-0">
          <circle cx="60" cy="60" r="52" fill="#e2e8f0" />
        </svg>
      );
    }

    if (rejectedCount === 0) {
      return (
        <svg viewBox="0 0 120 120" className="w-36 h-36 shrink-0 cursor-pointer">
          <circle
            cx="60"
            cy="60"
            r="52"
            fill="#16a34a"
            stroke={selectedSlice === 'approved' ? '#0f172a' : '#ffffff'}
            strokeWidth={selectedSlice === 'approved' ? '3' : '2'}
            onClick={() => setSelectedSlice(selectedSlice === 'approved' ? null : 'approved')}
          />
        </svg>
      );
    }

    if (approvedCount === 0) {
      return (
        <svg viewBox="0 0 120 120" className="w-36 h-36 shrink-0 cursor-pointer">
          <circle
            cx="60"
            cy="60"
            r="52"
            fill="#dc2626"
            stroke={selectedSlice === 'rejected' ? '#0f172a' : '#ffffff'}
            strokeWidth={selectedSlice === 'rejected' ? '3' : '2'}
            onClick={() => setSelectedSlice(selectedSlice === 'rejected' ? null : 'rejected')}
          />
        </svg>
      );
    }

    const approvedAngle = (approvedCount / decidedTotal) * 360;
    const rad = ((approvedAngle - 90) * Math.PI) / 180;
    const r = 52;
    const x = 60 + r * Math.cos(rad);
    const y = 60 + r * Math.sin(rad);
    const largeArcApproved = approvedAngle > 180 ? 1 : 0;
    const largeArcRejected = 360 - approvedAngle > 180 ? 1 : 0;

    const approvedPath = `M 60 60 L 60 ${60 - r} A ${r} ${r} 0 ${largeArcApproved} 1 ${x} ${y} Z`;
    const rejectedPath = `M 60 60 L ${x} ${y} A ${r} ${r} 0 ${largeArcRejected} 1 60 ${60 - r} Z`;

    return (
      <svg viewBox="0 0 120 120" className="w-36 h-36 shrink-0">
        <path
          d={approvedPath}
          fill="#16a34a"
          stroke="#ffffff"
          strokeWidth="2"
          className="cursor-pointer transition-opacity hover:opacity-90"
          onClick={() => setSelectedSlice(selectedSlice === 'approved' ? null : 'approved')}
        />
        <path
          d={rejectedPath}
          fill="#dc2626"
          stroke="#ffffff"
          strokeWidth="2"
          className="cursor-pointer transition-opacity hover:opacity-90"
          onClick={() => setSelectedSlice(selectedSlice === 'rejected' ? null : 'rejected')}
        />
      </svg>
    );
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Cabeçalho */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900">Dashboards & analytics</h1>
            {['UC-SM-01', 'UC-SM-02', 'UC-SM-04', 'UC-SM-05'].map((code) => (
              <span
                key={code}
                className="px-2 py-0.5 text-xs font-semibold rounded bg-blue-50 text-blue-700 border border-blue-100"
              >
                {code}
              </span>
            ))}
          </div>
          <p className="text-sm text-slate-500 mt-1">
            Scrum Master view. Every chart updates when you change the filters.
          </p>
        </div>

        <Button variant="outline" onClick={handleExportCsv} className="gap-2 bg-white">
          <Download size={16} /> Export data
        </Button>
      </div>

      {/* Separadores */}
      <div className="border-b border-slate-200 flex gap-6">
        {[
          { id: 'inbound', label: 'Inbound metrics' },
          { id: 'quality', label: 'Requirements quality' },
          { id: 'flow', label: 'Flow (lead / cycle time)' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.id
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Filtros */}
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div className="flex gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Period</label>
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800"
            >
              <option value="last_month">Last month</option>
              <option value="last_quarter">Last quarter</option>
              <option value="last_year">Last year</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Member</label>
            <select
              value={member}
              onChange={(e) => setMember(e.target.value)}
              className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800"
            >
              <option value="everyone">Everyone</option>
              {(data?.members || []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <span className="text-xs px-2.5 py-1 rounded-full bg-slate-100 text-slate-500">
          {loading ? 'Loading...' : 'Loads in < 3 s'}
        </span>
      </div>

      {/* Separador 1: Inbound metrics */}
      {activeTab === 'inbound' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Requests submitted over time</h2>
            <span className="text-sm text-slate-500">Total: {data?.inbound?.total ?? 0}</span>
          </div>

          {series.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-sm text-slate-400">
              No feature requests found for this period/member.
            </div>
          ) : (
            <>
              <div className="w-full overflow-x-auto">
                <svg viewBox="0 0 600 180" className="w-full h-48">
                  <line x1="30" y1="150" x2="570" y2="150" stroke="#cbd5e1" strokeWidth="1.5" />
                  {series.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#2563eb"
                      strokeWidth="2.5"
                      points={series
                        .map((pt, i) => {
                          const x = 50 + (i * 500) / (series.length - 1);
                          const y = 135 - (pt.count / maxVal) * 100;
                          return `${x},${y}`;
                        })
                        .join(' ')}
                    />
                  )}
                  {series.map((pt, i) => {
                    const x = series.length === 1 ? 300 : 50 + (i * 500) / (series.length - 1);
                    const y = 135 - (pt.count / maxVal) * 100;
                    const isSelected = selectedPoint === i;
                    return (
                      <g
                        key={pt.label}
                        className="cursor-pointer"
                        onClick={() => setSelectedPoint(i)}
                        onMouseEnter={() => setSelectedPoint(i)}
                      >
                        <circle
                          cx={x}
                          cy={y}
                          r={isSelected ? 7 : 5}
                          fill={isSelected ? '#2563eb' : '#ffffff'}
                          stroke="#2563eb"
                          strokeWidth="2.5"
                        />
                      </g>
                    );
                  })}
                </svg>
              </div>

              {series[selectedPoint] && (
                <div className="bg-blue-50 border border-blue-100 rounded-lg px-4 py-3 text-sm text-slate-700">
                  <span className="font-bold text-blue-700">{series[selectedPoint].label}:</span>{' '}
                  <span className="font-semibold">{series[selectedPoint].count}</span> requests
                  submitted ({series[selectedPoint].date}). Hover or click a point for the exact number.
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Separador 2: Requirements quality */}
      {activeTab === 'quality' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <h2 className="text-base font-semibold text-slate-900">Approved vs rejected</h2>

            <div className="flex flex-col sm:flex-row items-center gap-8">
              {renderPieSvg()}

              <div className="flex-1 w-full divide-y divide-slate-100">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedSlice(selectedSlice === 'approved' ? null : 'approved')
                  }
                  className={`w-full py-3 px-3 rounded-lg flex items-center justify-between text-sm transition-colors ${
                    selectedSlice === 'approved' ? 'bg-green-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-2.5 font-medium text-slate-800">
                    <span className="w-3 h-3 rounded-full bg-green-600 inline-block" />
                    Approved
                  </span>
                  <span className="font-semibold text-slate-900">
                    {approvedCount} ({approvedPct}%)
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setSelectedSlice(selectedSlice === 'rejected' ? null : 'rejected')
                  }
                  className={`w-full py-3 px-3 rounded-lg flex items-center justify-between text-sm transition-colors ${
                    selectedSlice === 'rejected' ? 'bg-red-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-2.5 font-medium text-slate-800">
                    <span className="w-3 h-3 rounded-full bg-red-600 inline-block" />
                    Rejected
                  </span>
                  <span className="font-semibold text-slate-900">
                    {rejectedCount} ({rejectedPct}%)
                  </span>
                </button>
              </div>
            </div>

            <p className="text-xs text-slate-500">Click a slice to list its requests.</p>
          </div>

          {selectedSlice && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  {selectedSlice === 'approved' ? 'Approved requests' : 'Rejected requests'} (
                  {sliceRequests.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setSelectedSlice(null)}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  Close list
                </button>
              </div>

              {sliceRequests.length === 0 ? (
                <p className="text-sm text-slate-400">No requests in this category.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {sliceRequests.map((req) => (
                    <div
                      key={req.id}
                      className="py-2.5 flex items-center justify-between gap-4 text-sm"
                    >
                      <div>
                        <p className="font-medium text-slate-900">{req.title}</p>
                        <p className="text-xs text-slate-500">
                          {req.category_label} · {req.author_name} · {req.created_at}
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${
                          selectedSlice === 'approved'
                            ? 'bg-green-100 text-green-700'
                            : 'bg-red-100 text-red-700'
                        }`}
                      >
                        {req.status_label}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Separador 3: Flow (lead / cycle time) */}
      {activeTab === 'flow' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Cartão esquerdo: Average lead time by task type */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-5">
              <h2 className="text-base font-semibold text-slate-900">
                Average lead time by task type
              </h2>

              <div className="space-y-4">
                {taskTypes.map((item) => {
                  const days = excludeWeekends ? item.avg_business_days : item.avg_days;
                  const widthPct = item.count > 0 ? Math.max(8, Math.round((days / maxLeadDays) * 100)) : 0;
                  const isSelected = selectedTaskType === item.key;

                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() =>
                        setSelectedTaskType(isSelected ? null : item.key)
                      }
                      className={`w-full text-left p-2 rounded-lg transition-colors ${
                        isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-4">
                        <span className="w-28 text-sm text-slate-700 shrink-0">{item.label}</span>
                        <div className="flex-1 h-3.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-blue-600 rounded-full transition-all duration-300"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                        <span className="w-12 text-right text-sm font-semibold text-slate-900 shrink-0">
                          {days} d
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedTypeObj && selectedTypeObj.state_breakdown?.length > 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
                  <p className="text-xs font-semibold text-slate-700">
                    {selectedTypeObj.label} — time split across states:
                  </p>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    {selectedTypeObj.state_breakdown.map((st) => (
                      <div key={st.state} className="bg-white border border-slate-200 rounded p-2">
                        <p className="text-slate-500">{st.state}</p>
                        <p className="font-semibold text-slate-900 mt-0.5">
                          {excludeWeekends ? st.business_days : st.days} d ({st.pct}%)
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2 pt-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={excludeWeekends}
                  onChange={(e) => setExcludeWeekends(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                Exclude weekends and holidays
              </label>
              <p className="text-xs text-slate-500">
                Click a bar to see how the time splits across states.
              </p>
            </div>
          </div>

          {/* Cartão direito: Cycle time per task */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Cycle time per task</h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setZoomPct((z) => Math.max(50, z - 25))}
                  className="w-8 h-8 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium"
                >
                  −
                </button>
                <button
                  type="button"
                  onClick={() => setZoomPct((z) => Math.min(200, z + 25))}
                  className="w-8 h-8 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium"
                >
                  +
                </button>
              </div>
            </div>

            {cycleTasks.length === 0 ? (
              <div className="h-48 flex items-center justify-center text-sm text-slate-400">
                No tasks found for this period/member.
              </div>
            ) : (
              <div className="w-full">
                <svg viewBox="0 0 460 190" className="w-full h-48 overflow-visible">
                  {/* Linha de base */}
                  <line x1="20" y1="160" x2="440" y2="160" stroke="#cbd5e1" strokeWidth="1.5" />

                  {/* Linha tracejada da média */}
                  {(() => {
                    const avgY = Math.max(
                      20,
                      Math.min(155, 155 - (avgCycleDays / scaledMaxCycle) * 125)
                    );
                    return (
                      <g>
                        <line
                          x1="20"
                          y1={avgY}
                          x2="440"
                          y2={avgY}
                          stroke="#64748b"
                          strokeWidth="1.5"
                          strokeDasharray="5 4"
                        />
                        <text
                          x="440"
                          y={avgY - 6}
                          textAnchor="end"
                          fontSize="11"
                          fill="#64748b"
                        >
                          average {avgCycleDays} d
                        </text>
                      </g>
                    );
                  })()}

                  {/* Pontos de dispersão por tarefa */}
                  {cycleTasks.map((task, idx) => {
                    const x =
                      cycleTasks.length === 1
                        ? 230
                        : 40 + (idx * 380) / (cycleTasks.length - 1);
                    const y = Math.max(
                      16,
                      Math.min(154, 155 - (task.cycle_days / scaledMaxCycle) * 125)
                    );
                    const isHovered = hoveredTask?.id === task.id;

                    return (
                      <circle
                        key={task.id}
                        cx={x}
                        cy={y}
                        r={isHovered ? 8 : task.is_outlier ? 7 : 5.5}
                        fill={task.is_outlier ? '#dc2626' : '#cbd5e1'}
                        stroke={task.is_outlier ? '#7f1d1d' : '#334155'}
                        strokeWidth="1.5"
                        className="cursor-pointer transition-all"
                        onMouseEnter={() => setHoveredTask(task)}
                        onClick={() => setHoveredTask(task)}
                      />
                    );
                  })}
                </svg>

                {hoveredTask && (
                  <div className="mt-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-700 flex items-center justify-between">
                    <span>
                      <strong className="text-slate-900">{hoveredTask.code}</strong> —{' '}
                      {hoveredTask.title} ({hoveredTask.task_type})
                    </span>
                    <span className="font-semibold text-slate-900">{hoveredTask.cycle_days} d</span>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center gap-3 flex-wrap pt-1">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-red-50 text-red-700">
                <span className="w-2 h-2 rounded-full bg-red-600 inline-block" />
                Above 1 std. deviation
              </span>
              <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
                Zoom {zoomPct}%
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}