import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Flag, GitBranch, ListOrdered, Pencil, Plus, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import DependenciesView from './DependenciesView';

const API_BASE_URL = 'http://localhost:8000/api';
const API_RELEASES_URL = `${API_BASE_URL}/releases/`;
const API_MILESTONES_URL = `${API_BASE_URL}/milestones/`;
const API_REQUESTS_URL = `${API_BASE_URL}/requests/`;
const API_TEAMS_URL = `${API_BASE_URL}/teams/`;
const API_ROADMAP_URL = `${API_BASE_URL}/roadmap/`; // dados da projeção (pontos que faltam, dias por sprint)

// Só estes pedidos podem entrar no roadmap (a mesma regra do backend)
const ROADMAP_FEATURE_STATUSES = ['approved', 'planned', 'in_progress', 'completed'];

const STATUS_STYLES = {
  released: { bar: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-700 border-emerald-200', label: 'Released' },
  in_progress: { bar: 'bg-blue-600', chip: 'bg-blue-50 text-blue-700 border-blue-200', label: 'In progress' },
  planned: { bar: 'bg-slate-400', chip: 'bg-slate-100 text-slate-700 border-slate-200', label: 'Planned' },
};

const HEALTH_STYLES = {
  on_track: { dot: 'bg-emerald-500', label: 'On track' },
  at_risk: { dot: 'bg-amber-500', label: 'At risk' },
  late: { dot: 'bg-red-500', label: 'Late' },
  done: { dot: 'bg-slate-400', label: 'Done' },
  no_features: { dot: 'bg-slate-300', label: 'No requests yet' },
};

const EMPTY_RELEASE = {
  name: '',
  version: '',
  description: '',
  team: '',
  start_date: '',
  target_date: '',
  status: 'planned',
  feature_ids: [],
};

const EMPTY_MILESTONE = {
  title: '',
  description: '',
  target_date: '',
  release: '',
  feature_ids: [],
};

const toList = (data) => (Array.isArray(data) ? data : data?.results || []);

// As datas vêm da API como "AAAA-MM-DD"; assim não há desvios de fuso horário
const parseDate = (value) => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
};

const formatDate = (value) =>
  parseDate(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

// Lê a primeira mensagem de erro que o Django REST devolve
const extractError = (data, fallback) => {
  if (!data || typeof data !== 'object') return fallback;
  if (typeof data.detail === 'string') return data.detail;
  const first = Object.values(data)[0];
  if (Array.isArray(first)) return first[0];
  if (typeof first === 'string') return first;
  return fallback;
};

// Escalas da linha temporal: cada coluna é uma semana, um mês ou um trimestre
const SCALES = {
  weeks: { label: 'Weeks', columnWidth: 76, minColumns: 8 },
  months: { label: 'Months', columnWidth: 120, minColumns: 6 },
  quarters: { label: 'Quarters', columnWidth: 160, minColumns: 4 },
};

const startOfUnit = (date, scale) => {
  if (scale === 'weeks') {
    const daysSinceMonday = (date.getDay() + 6) % 7;
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysSinceMonday);
  }
  if (scale === 'quarters') return new Date(date.getFullYear(), Math.floor(date.getMonth() / 3) * 3, 1);
  return new Date(date.getFullYear(), date.getMonth(), 1);
};

const nextUnit = (date, scale) => {
  if (scale === 'weeks') return addDays(date, 7);
  if (scale === 'quarters') return new Date(date.getFullYear(), date.getMonth() + 3, 1);
  return new Date(date.getFullYear(), date.getMonth() + 1, 1);
};

const unitLabel = (date, scale) => {
  if (scale === 'weeks') return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
  if (scale === 'quarters') return `Q${Math.floor(date.getMonth() / 3) + 1} ${date.getFullYear()}`;
  return date.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
};

// "16 Nov" (com o ano só quando não é o ano atual)
const formatShort = (value) => {
  const date = parseDate(value);
  const options = { day: '2-digit', month: 'short' };
  if (date.getFullYear() !== new Date().getFullYear()) options.year = '2-digit';
  return date.toLocaleDateString('en-GB', options);
};

const formatRange = (start, end) => `${formatShort(start)} – ${formatShort(end)}`;

// ---- Projeção e zoom (P15) ----
const NORMAL_VELOCITY = 30; // pontos por sprint considerados "normais"
const MIN_VELOCITY = 16;
const MAX_VELOCITY = 40;
const MIN_ZOOM = 50;
const MAX_ZOOM = 200;
const ZOOM_STEP = 25;
const DAY_MS = 24 * 60 * 60 * 1000;

const daysBetween = (from, to) => Math.round((to - from) / DAY_MS);

const formatDateObj = (date) =>
  date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

// Data de fim projetada de uma release.
// Com os dados de /api/roadmap/: pontos que faltam (desta release e das anteriores) ÷ velocidade
// = nº de sprints, e cada sprint dura `sprintDays` dias. Sem esses dados, estima-se pelo progresso.
// A velocidade do simulador não é guardada.
const projectRelease = (release, velocity, info, sprintDays) => {
  if (release.status === 'released') {
    return { date: parseDate(release.target_date), slipDays: 0, health: 'done', label: 'Released' };
  }
  if (release.features.length === 0) {
    return { date: parseDate(release.target_date), slipDays: 0, health: 'no_features', label: '—' };
  }

  const start = parseDate(release.start_date);
  const target = parseDate(release.target_date);
  const planned = Math.max(1, daysBetween(start, target));
  const today = parseDate(todayISO());

  let date;
  if (info) {
    // Stories já em sprints acabam quando a sprint acaba; o resto estima-se pelos pontos
    const sprintEnd = info.sprint_end ? parseDate(info.sprint_end) : null;
    const pointsDate =
      info.remaining_points > 0
        ? addDays(today, Math.ceil(info.cumulative_remaining_points / velocity) * sprintDays)
        : null;
    date = [sprintEnd, pointsDate].filter(Boolean).reduce((latest, d) => (d > latest ? d : latest), target);
  } else {
    const remaining = Math.round((1 - release.progress / 100) * planned * (NORMAL_VELOCITY / velocity));
    date = addDays(today > start ? today : start, remaining);
  }
  const slipDays = Math.max(0, daysBetween(target, date));

  let health;
  if (today > target) {
    health = 'late';
  } else if (info) {
    // Em dia; em risco até uma sprint de atraso; atrasada acima disso
    health = slipDays === 0 ? 'on_track' : slipDays <= sprintDays ? 'at_risk' : 'late';
  } else {
    health = release.health;
    if (velocity !== NORMAL_VELOCITY) {
      health = slipDays > planned * 0.15 ? 'at_risk' : 'on_track';
    }
  }

  return {
    date,
    slipDays,
    health,
    label: slipDays > 0 ? `${formatDateObj(date)} (+${slipDays} d)` : 'on time',
  };
};

// Quanto do prazo da release já passou (0–100%); o progresso só sobe com pedidos concluídos
const elapsedPct = (release) => {
  const start = parseDate(release.start_date);
  const end = addDays(parseDate(release.target_date), 1);
  return Math.round(Math.min(1, Math.max(0, (new Date() - start) / (end - start))) * 100);
};

// Calcula as colunas visíveis e a posição (em %) de cada data na linha temporal
const buildTimeline = (releases, milestones, scale, extraDates = [], zoom = 100) => {
  const dates = [new Date()];
  releases.forEach((release) => {
    dates.push(parseDate(release.start_date), parseDate(release.target_date));
  });
  milestones.forEach((milestone) => dates.push(parseDate(milestone.target_date)));
  extraDates.forEach((date) => dates.push(date));

  const min = new Date(Math.min(...dates));
  const max = new Date(Math.max(...dates));
  const start = startOfUnit(min, scale);
  const lastDay = addDays(max, 1);

  const columns = [];
  let cursor = start;
  while (cursor < lastDay || columns.length < SCALES[scale].minColumns) {
    const next = nextUnit(cursor, scale);
    columns.push({ start: cursor, end: next });
    cursor = next;
  }

  const span = cursor - start;
  const pct = (date) => Math.min(100, Math.max(0, ((date - start) / span) * 100));

  return {
    columns: columns.map((column) => ({
      key: column.start.toISOString(),
      label: unitLabel(column.start, scale),
      left: pct(column.start),
      width: pct(column.end) - pct(column.start),
    })),
    pct,
    todayPct: pct(new Date()),
    minWidth: Math.round(220 + columns.length * SCALES[scale].columnWidth * (zoom / 100)),
  };
};

function StatusChip({ status }) {
  const style = STATUS_STYLES[status] || STATUS_STYLES.planned;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-xs font-medium ${style.chip}`}>
      {style.label}
    </span>
  );
}

function HealthBadge({ health }) {
  const style = HEALTH_STYLES[health] || HEALTH_STYLES.on_track;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
      <span className={`w-2 h-2 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
}

// onNavigate: usado pelos botões "Milestone" e "Release" para abrir o ecrã de criação (P16)
export default function RoadmapPage({ onNavigate = () => {} }) {
  const { token, user } = useAuth();
  // Planear releases e milestones: Product Owner ou administrador (igual ao backend)
  const canPlan = Boolean(user?.is_admin || user?.role === 'product_owner');

  const [releases, setReleases] = useState([]);
  const [milestones, setMilestones] = useState([]);
  const [teams, setTeams] = useState([]);
  const [overview, setOverview] = useState(null); // { sprintDays, defaultPoints, byId }
  const [candidates, setCandidates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [view, setView] = useState('timeline'); // 'dependencies' | 'timeline' | 'list'
  const [scale, setScale] = useState('months');
  const [teamFilter, setTeamFilter] = useState('all');
  const [selected, setSelected] = useState(null); // { type: 'release' | 'milestone', id }
  const [form, setForm] = useState(null); // { type, id, values }
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [velocity, setVelocity] = useState(NORMAL_VELOCITY); // só para simular, não é guardado

  // Pedido à API com o token; em caso de erro devolve a mensagem do backend
  const apiFetch = useCallback(
    async (url, options = {}) => {
      const response = await fetch(url, {
        ...options,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          ...(options.headers || {}),
        },
      });
      const data = response.status === 204 ? null : await response.json().catch(() => null);
      if (!response.ok) throw new Error(extractError(data, 'Ocorreu um erro. Tenta novamente.'));
      return data;
    },
    [token]
  );

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [releaseData, milestoneData, overviewData] = await Promise.all([
        apiFetch(API_RELEASES_URL),
        apiFetch(API_MILESTONES_URL),
        apiFetch(API_ROADMAP_URL).catch(() => null), // sem isto a projeção usa o progresso
      ]);
      setReleases(toList(releaseData));
      setMilestones(toList(milestoneData));
      setOverview(
        overviewData && Array.isArray(overviewData.releases)
          ? {
              sprintDays: overviewData.sprint_days,
              defaultPoints: overviewData.default_points,
              byId: Object.fromEntries(overviewData.releases.map((r) => [r.id, r])),
            }
          : null
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (token) loadAll();
  }, [token, loadAll]);

  // Equipas e pedidos para os formulários: só quem planeia precisa deles
  useEffect(() => {
    if (!token || !canPlan) return;
    apiFetch(API_TEAMS_URL)
      .then((data) => setTeams(toList(data)))
      .catch(() => setTeams([]));
    apiFetch(API_REQUESTS_URL)
      .then((data) => setCandidates(toList(data).filter((r) => ROADMAP_FEATURE_STATUSES.includes(r.status))))
      .catch(() => setCandidates([]));
  }, [token, canPlan, apiFetch]);

  // A mensagem de sucesso desaparece sozinha
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(''), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  // Equipas que aparecem nas releases (para o filtro)
  const teamOptions = useMemo(() => {
    const map = new Map();
    releases.forEach((release) => {
      if (release.team) map.set(String(release.team), release.team_name);
    });
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [releases]);

  const visibleReleases = useMemo(() => {
    if (teamFilter === 'all') return releases;
    if (teamFilter === 'none') return releases.filter((release) => !release.team);
    return releases.filter((release) => String(release.team) === teamFilter);
  }, [releases, teamFilter]);

  const visibleMilestones = useMemo(() => {
    if (teamFilter === 'all') return milestones;
    const ids = new Set(visibleReleases.map((release) => release.id));
    return milestones.filter((milestone) => milestone.release && ids.has(milestone.release));
  }, [milestones, visibleReleases, teamFilter]);

  // Projeção de cada release à velocidade escolhida no simulador
  const projections = useMemo(() => {
    const map = {};
    releases.forEach((release) => {
      map[release.id] = projectRelease(release, velocity, overview?.byId[release.id], overview?.sprintDays ?? 14);
    });
    return map;
  }, [releases, velocity, overview]);

  const timeline = useMemo(
    () =>
      buildTimeline(
        visibleReleases,
        visibleMilestones,
        scale,
        visibleReleases.map((release) => projections[release.id].date),
        zoom
      ),
    [visibleReleases, visibleMilestones, scale, projections, zoom]
  );

  // Em que release está cada pedido (cada pedido só pode estar numa)
  const featureRelease = useMemo(() => {
    const map = {};
    releases.forEach((release) => release.features.forEach((feature) => { map[feature.id] = release; }));
    return map;
  }, [releases]);

  const selectedRelease =
    selected?.type === 'release' ? releases.find((release) => release.id === selected.id) || null : null;
  const selectedMilestone =
    selected?.type === 'milestone' ? milestones.find((milestone) => milestone.id === selected.id) || null : null;

  const select = (type, id) => {
    setSelected({ type, id });
    setConfirmDelete(false);
  };

  // ---- Formulários (só para editar; criar abre o ecrã P16) ----
  const openReleaseForm = (release = null) => {
    setFormError('');
    setForm({
      type: 'release',
      id: release?.id ?? null,
      values: release
        ? {
            name: release.name,
            version: release.version,
            description: release.description || '',
            team: release.team ?? '',
            start_date: release.start_date,
            target_date: release.target_date,
            status: release.status,
            feature_ids: release.features.map((feature) => feature.id),
          }
        : { ...EMPTY_RELEASE, start_date: todayISO() },
      // Pedidos que já estão nesta release (podem não estar na lista de candidatos)
      ownFeatures: release ? release.features : [],
    });
  };

  const openMilestoneForm = (milestone = null) => {
    setFormError('');
    setForm({
      type: 'milestone',
      id: milestone?.id ?? null,
      values: milestone
        ? {
            title: milestone.title,
            description: milestone.description || '',
            target_date: milestone.target_date,
            release: milestone.release ?? '',
            feature_ids: milestone.features.map((feature) => feature.id),
          }
        : { ...EMPTY_MILESTONE },
      ownFeatures: milestone ? milestone.features : [],
    });
  };

  const setField = (field) => (e) => {
    const value = e.target.value;
    setForm((prev) => ({ ...prev, values: { ...prev.values, [field]: value } }));
  };

  const toggleFeature = (id) =>
    setForm((prev) => {
      const ids = prev.values.feature_ids;
      return {
        ...prev,
        values: { ...prev.values, feature_ids: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] },
      };
    });

  const featureOptions = useMemo(() => {
    if (!form) return [];
    const map = new Map(candidates.map((feature) => [feature.id, feature]));
    (form.ownFeatures || []).forEach((feature) => {
      if (!map.has(feature.id)) map.set(feature.id, feature);
    });
    return [...map.values()];
  }, [form, candidates]);

  const handleSubmitForm = async (e) => {
    e.preventDefault();
    if (!form || saving) return;
    const isRelease = form.type === 'release';
    const base = isRelease ? API_RELEASES_URL : API_MILESTONES_URL;
    const { values } = form;
    const payload = isRelease
      ? {
          name: values.name,
          version: values.version,
          description: values.description,
          team: values.team === '' ? null : Number(values.team),
          start_date: values.start_date,
          target_date: values.target_date,
          status: values.status,
          feature_ids: values.feature_ids,
        }
      : {
          title: values.title,
          description: values.description,
          target_date: values.target_date,
          release: values.release === '' ? null : Number(values.release),
          feature_ids: values.feature_ids,
        };

    setSaving(true);
    setFormError('');
    try {
      const saved = await apiFetch(form.id ? `${base}${form.id}/` : base, {
        method: form.id ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      setForm(null);
      setNotice(`${isRelease ? 'Release' : 'Milestone'} "${saved.name || saved.title}" saved.`);
      await loadAll();
      select(form.type, saved.id);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (type, item) => {
    const base = type === 'release' ? API_RELEASES_URL : API_MILESTONES_URL;
    setError('');
    try {
      await apiFetch(`${base}${item.id}/`, { method: 'DELETE' });
      setConfirmDelete(false);
      setSelected(null);
      setNotice(`${type === 'release' ? 'Release' : 'Milestone'} "${item.name || item.title}" deleted.`);
      await loadAll();
    } catch (err) {
      setConfirmDelete(false);
      setError(err.message);
    }
  };

  const renderViewSwitcher = () => (
    <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5" role="group" aria-label="View">
      <button
        type="button"
        onClick={() => setView('dependencies')}
        aria-pressed={view === 'dependencies'}
        className={`px-3 py-1.5 rounded text-sm font-medium flex items-center gap-1.5 ${
          view === 'dependencies' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
        }`}
      >
        <GitBranch size={14} /> Dependencies
      </button>
      <button
        type="button"
        onClick={() => setView('timeline')}
        aria-pressed={view === 'timeline'}
        className={`px-3 py-1.5 rounded text-sm font-medium flex items-center gap-1.5 ${
          view === 'timeline' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
        }`}
      >
        <CalendarDays size={14} /> Timeline
      </button>
      <button
        type="button"
        onClick={() => setView('list')}
        aria-pressed={view === 'list'}
        className={`px-3 py-1.5 rounded text-sm font-medium flex items-center gap-1.5 ${
          view === 'list' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
        }`}
      >
        <ListOrdered size={14} /> Release list
      </button>
    </div>
  );

  // ---- Vista UC-DEV-03: Grafo de Dependências ----
  if (view === 'dependencies') {
    return (
      <DependenciesView viewSwitcher={renderViewSwitcher()} />
    );
  }

  if (loading) {
    return <div className="text-sm text-slate-500">A carregar roadmap...</div>;
  }

  // ---- Partes do ecrã (Releases & Milestones) ----
  const renderDeleteActions = (type, item) =>
    confirmDelete ? (
      <div className="flex items-center gap-2">
        <span className="text-xs text-slate-600">Delete {type}?</span>
        <button
          type="button"
          onClick={() => handleDelete(type, item)}
          className="px-2 py-1 rounded text-xs font-medium text-white bg-red-600 hover:bg-red-700"
        >
          Yes
        </button>
        <button
          type="button"
          onClick={() => setConfirmDelete(false)}
          className="px-2 py-1 rounded text-xs font-medium text-slate-600 hover:bg-slate-100"
        >
          No
        </button>
      </div>
    ) : (
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => (type === 'release' ? openReleaseForm(item) : openMilestoneForm(item))}
        >
          <Pencil /> Edit
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => setConfirmDelete(true)}
          className="text-slate-500 hover:text-red-600"
        >
          <Trash2 /> Delete
        </Button>
      </div>
    );

  const renderFeatureList = (features) =>
    features.length === 0 ? (
      <p className="text-sm text-slate-500">No features linked yet.</p>
    ) : (
      <ul className="space-y-1.5">
        {features.map((feature) => (
          <li key={feature.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="text-slate-800 truncate">{feature.title}</span>
            <span className="text-xs text-slate-500 shrink-0">{feature.status_label}</span>
          </li>
        ))}
      </ul>
    );

  const renderReleasePanel = (release) => {
    const done = release.features.filter((feature) => feature.status === 'completed').length;
    // Com stories, o progresso segue o quadro da sprint; sem stories, conta os pedidos concluídos
    const info = overview?.byId[release.id];
    const progress = info?.stories_total > 0 ? Math.round((info.stories_done * 100) / info.stories_total) : release.progress;
    const releaseMilestones = milestones.filter((milestone) => milestone.release === release.id);
    return (
      <section className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-slate-500">Release</p>
            <h2 className="text-lg font-semibold text-slate-900 truncate">{release.name}</h2>
            <p className="text-sm text-slate-500">
              v{release.version}
              {release.team_name ? ` · ${release.team_name}` : ''}
            </p>
          </div>
          <StatusChip status={release.status} />
        </div>

        <div className="text-sm space-y-1.5">
          <p>
            <span className="text-slate-500">Dates: </span>
            {formatDate(release.start_date)} → {formatDate(release.target_date)}
          </p>
          <p>
            <span className="text-slate-500">Projected: </span>
            {projections[release.id].label}
          </p>
          <p className="flex items-center gap-2">
            <span className="text-slate-500">Health:</span>
            <HealthBadge health={projections[release.id].health} />
          </p>
          {release.status !== 'released' && release.features.length > 0 && (
            <p className="text-[11px] text-slate-400">
              {info?.sprint_end && `Stories planned in sprints until ${formatDate(info.sprint_end)}. `}
              {info
                ? info.remaining_points > 0 &&
                  `${info.cumulative_remaining_points} points not yet in a sprint (this release and the ones before it), at ${velocity} points per sprint and ${overview.sprintDays} days per sprint.`
                : `Projection assumes a velocity of ${velocity} points per sprint (normal = ${NORMAL_VELOCITY}).`}
              {overview?.byId[release.id]?.unestimated_features > 0 &&
                ` ${overview.byId[release.id].unestimated_features} request(s) without an estimate count as ${overview.defaultPoints} points each.`}
            </p>
          )}
        </div>

        <div>
          <div className="flex justify-between text-xs text-slate-500 mb-1">
            <span>Progress</span>
            <span>{release.features.length > 0 ? `${progress}%` : '—'}</span>
          </div>
          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full bg-blue-600" style={{ width: `${progress}%` }} />
          </div>
          <p className="text-xs text-slate-600 mt-1.5">
            {release.features.length > 0
              ? `${done} of ${release.features.length} requests completed`
              : 'No requests in this release yet.'}
          </p>
          {info?.stories_total > 0 ? (
            <p className="text-[11px] text-slate-400">
              {info.stories_done} of {info.stories_total} user stories done (from the sprint board).
            </p>
          ) : (
            <p className="text-[11px] text-slate-400">
              Counts the requests in this release whose status is Completed.
            </p>
          )}
          <p className="text-xs text-slate-600 mt-1.5">Time elapsed: {elapsedPct(release)}%</p>
        </div>

        {release.description && (
          <p className="text-sm text-slate-700 whitespace-pre-line">{release.description}</p>
        )}

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Feature requests</h3>
          {renderFeatureList(release.features)}
        </div>

        <button
          type="button"
          onClick={() => setView('dependencies')}
          className="text-sm font-medium text-blue-700 hover:underline"
        >
          Go to dependency
        </button>

        {releaseMilestones.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Milestones</h3>
            <ul className="space-y-1.5">
              {releaseMilestones.map((milestone) => (
                <li key={milestone.id}>
                  <button
                    type="button"
                    onClick={() => select('milestone', milestone.id)}
                    className="flex items-center gap-2 text-sm text-slate-700 hover:text-blue-700"
                  >
                    <Flag size={14} /> {milestone.title} · {formatDate(milestone.target_date)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {canPlan && <div className="pt-3 border-t border-slate-200">{renderDeleteActions('release', release)}</div>}
      </section>
    );
  };

  const renderMilestonePanel = (milestone) => (
    <section className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
      <div>
        <p className="text-xs text-slate-500">Milestone</p>
        <h2 className="text-lg font-semibold text-slate-900">{milestone.title}</h2>
        <p className="text-sm text-slate-500 flex items-center gap-1.5">
          <CalendarDays size={14} /> {formatDate(milestone.target_date)}
        </p>
      </div>

      {milestone.release && (
        <p className="text-sm">
          <span className="text-slate-500">Release: </span>
          <button
            type="button"
            onClick={() => select('release', milestone.release)}
            className="font-medium text-blue-700 hover:underline"
          >
            {milestone.release_name}
          </button>
        </p>
      )}

      {milestone.description && (
        <p className="text-sm text-slate-700 whitespace-pre-line">{milestone.description}</p>
      )}

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Depends on</h3>
        {renderFeatureList(milestone.features)}
      </div>

      <button
        type="button"
        onClick={() => setView('dependencies')}
        className="text-sm font-medium text-blue-700 hover:underline"
      >
        Go to dependency
      </button>

      {canPlan && <div className="pt-3 border-t border-slate-200">{renderDeleteActions('milestone', milestone)}</div>}
    </section>
  );

  const renderTimeline = () => (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
      <div style={{ minWidth: `${timeline.minWidth}px` }}>
        {/* Colunas da escala (semanas, meses ou trimestres) */}
        <div className="grid grid-cols-[220px_1fr] border-b border-slate-200">
          <div className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Release</div>
          <div className="relative h-8">
            {timeline.columns.map((column) => (
              <div
                key={column.key}
                className="absolute inset-y-0 border-l border-slate-100 px-2 py-2 text-xs text-slate-500 whitespace-nowrap"
                style={{ left: `${column.left}%`, width: `${column.width}%` }}
              >
                {column.label}
              </div>
            ))}
          </div>
        </div>

        {/* Uma linha por release */}
        {visibleReleases.map((release) => {
          const style = STATUS_STYLES[release.status] || STATUS_STYLES.planned;
          const left = timeline.pct(parseDate(release.start_date));
          const right = timeline.pct(addDays(parseDate(release.target_date), 1));
          const width = Math.max(right - left, 1.5);
          const isSelected = selectedRelease?.id === release.id;
          const range = formatRange(release.start_date, release.target_date);
          const projection = projections[release.id];
          const projEnd = timeline.pct(projection.date);
          return (
            <div key={release.id} className="grid grid-cols-[220px_1fr] border-b border-slate-100">
              <button
                type="button"
                onClick={() => select('release', release.id)}
                className={`text-left px-4 py-3 hover:bg-slate-50 min-w-0 ${isSelected ? 'bg-blue-50' : ''}`}
              >
                <p className="text-sm font-medium text-slate-900 truncate">{release.name}</p>
                <p className="text-xs text-slate-500 truncate">
                  v{release.version} · {range}
                </p>
                {release.description && (
                  <p className="text-xs text-slate-400 truncate">{release.description}</p>
                )}
                <span className="mt-1 block">
                  <HealthBadge health={projection.health} />
                </span>
              </button>
              <div className="relative min-h-[64px]">
                {/* Linhas das colunas, para se ver onde a barra começa e acaba */}
                {timeline.columns.map((column) => (
                  <div
                    key={column.key}
                    className="absolute inset-y-0 border-l border-slate-100"
                    style={{ left: `${column.left}%` }}
                  />
                ))}
                <div className="absolute inset-y-0 w-px bg-red-400/70" style={{ left: `${timeline.todayPct}%` }} />
                <button
                  type="button"
                  onClick={() => select('release', release.id)}
                  aria-label={`Release ${release.name}`}
                  title={`${release.name} · ${formatDate(release.start_date)} → ${formatDate(release.target_date)}`}
                  className={`absolute top-1/2 -translate-y-1/2 h-8 rounded-md px-2 text-left text-xs font-medium leading-8 text-white truncate ${
                    style.bar
                  } ${isSelected ? 'ring-2 ring-offset-1 ring-blue-400' : ''}`}
                  style={{ left: `${left}%`, width: `${width}%` }}
                >
                  {range}
                </button>
                {/* Atraso projetado: tracejado desde a data planeada até à data projetada */}
                {projection.slipDays > 0 && projEnd > left + width && (
                  <div
                    className={`absolute top-1/2 -translate-y-1/2 h-8 rounded-r-md border-2 border-dashed ${
                      projection.health === 'late'
                        ? 'border-red-400 bg-red-100/60'
                        : projection.health === 'at_risk'
                          ? 'border-amber-400 bg-amber-100/60'
                          : 'border-slate-300 bg-slate-100/60'
                    }`}
                    style={{ left: `${left + width}%`, width: `${projEnd - left - width}%` }}
                    title={`Projected: ${projection.label}`}
                  />
                )}
              </div>
            </div>
          );
        })}

        {/* Milestones */}
        <div className="grid grid-cols-[220px_1fr]">
          <div className="px-4 py-3 text-sm font-medium text-slate-700 flex items-center gap-2">
            <Flag size={14} /> Milestones
          </div>
          <div className="relative h-16">
            <div className="absolute inset-y-0 w-px bg-red-400/70" style={{ left: `${timeline.todayPct}%` }} />
            {visibleMilestones.map((milestone) => {
              const isSelected = selectedMilestone?.id === milestone.id;
              return (
                <button
                  key={milestone.id}
                  type="button"
                  onClick={() => select('milestone', milestone.id)}
                  aria-label={`Milestone ${milestone.title}`}
                  title={`${milestone.title} · ${formatDate(milestone.target_date)}`}
                  className="absolute top-2 -translate-x-1/2 flex flex-col items-center gap-0.5"
                  style={{ left: `${timeline.pct(parseDate(milestone.target_date))}%` }}
                >
                  <span className={`w-3.5 h-3.5 rotate-45 ${isSelected ? 'bg-blue-600' : 'bg-amber-500'}`} />
                  <span className="text-[11px] text-slate-700 whitespace-nowrap">{milestone.title}</span>
                  <span className="text-[10px] text-slate-400 whitespace-nowrap">
                    {formatShort(milestone.target_date)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );

  const renderList = () => (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
      <div className="min-w-[760px]">
        <div className="grid grid-cols-[minmax(240px,2.4fr)_1fr_1.4fr_1fr_1fr] gap-3 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 bg-slate-50">
          <span>Release</span>
          <span>Team</span>
          <span>Dates</span>
          <span>Status</span>
          <span>Health</span>
        </div>
        {visibleReleases.map((release) => (
          <button
            key={release.id}
            type="button"
            onClick={() => select('release', release.id)}
            className={`grid grid-cols-[minmax(240px,2.4fr)_1fr_1.4fr_1fr_1fr] gap-3 w-full text-left px-4 py-3 border-t border-slate-100 text-sm hover:bg-slate-50 ${
              selectedRelease?.id === release.id ? 'bg-blue-50' : ''
            }`}
          >
            <span className="min-w-0">
              <span className="block font-medium text-slate-900 truncate">{release.name}</span>
              <span className="block text-xs text-slate-500">v{release.version}</span>
              {release.description && (
                <span className="block text-xs text-slate-400 truncate">{release.description}</span>
              )}
            </span>
            <span className="text-slate-600 truncate">{release.team_name || '—'}</span>
            <span className="text-slate-600">
              {formatDate(release.start_date)} → {formatDate(release.target_date)}
              <span className="block text-xs text-slate-400">Projected: {projections[release.id].label}</span>
            </span>
            <span>
              <StatusChip status={release.status} />
            </span>
            <span>
              <HealthBadge health={projections[release.id].health} />
            </span>
          </button>
        ))}
      </div>
    </div>
  );

  const renderFeatureChecklist = () => (
    <fieldset className="space-y-2">
      <legend className="text-xs font-medium text-slate-600">
        {form.type === 'release' ? 'Features included' : 'Linked features (the milestone depends on them)'}
      </legend>
      {featureOptions.length === 0 ? (
        <p className="text-xs text-slate-500">
          There are no approved feature requests yet. Requests must be approved before they enter the roadmap.
        </p>
      ) : (
        <ul className="max-h-48 overflow-y-auto border border-slate-200 rounded-md divide-y divide-slate-100">
          {featureOptions.map((feature) => {
            const otherRelease = featureRelease[feature.id];
            const blocked = form.type === 'release' && otherRelease && otherRelease.id !== form.id;
            return (
              <li key={feature.id} className="px-3 py-2">
                <label
                  className={`flex items-center gap-2 text-sm ${blocked ? 'text-slate-400' : 'text-slate-800 cursor-pointer'}`}
                >
                  <input
                    type="checkbox"
                    checked={form.values.feature_ids.includes(feature.id)}
                    onChange={() => toggleFeature(feature.id)}
                    disabled={blocked}
                  />
                  <span className="flex-1 truncate">{feature.title}</span>
                  <span className="text-xs text-slate-500 shrink-0">
                    {blocked ? `in ${otherRelease.name}` : feature.status_label || feature.status}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-slate-500">{form.values.feature_ids.length} selected</p>
    </fieldset>
  );

  const renderForm = () => {
    const isRelease = form.type === 'release';
    const { values } = form;
    const title = `${form.id ? 'Edit' : 'New'} ${isRelease ? 'release' : 'milestone'}`;
    return (
      <div
        className="fixed inset-0 z-50 bg-slate-900/40 flex items-start justify-center overflow-y-auto p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="roadmap-form-title"
      >
        <form onSubmit={handleSubmitForm} className="bg-white rounded-xl shadow-xl w-full max-w-lg p-6 space-y-4 my-8">
          <div className="flex items-center justify-between">
            <h2 id="roadmap-form-title" className="text-lg font-semibold text-slate-900">
              {title}
            </h2>
            <button
              type="button"
              onClick={() => setForm(null)}
              aria-label="Close"
              className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            >
              <X size={18} />
            </button>
          </div>

          {formError && (
            <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-sm text-destructive">
              {formError}
            </div>
          )}

          {isRelease ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="release-name" className="text-xs font-medium text-slate-600">Name *</label>
                  <Input id="release-name" value={values.name} onChange={setField('name')} maxLength={80} required placeholder="Spring release" />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="release-version" className="text-xs font-medium text-slate-600">Version *</label>
                  <Input id="release-version" value={values.version} onChange={setField('version')} maxLength={20} required placeholder="1.2.0" />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="release-start" className="text-xs font-medium text-slate-600">Start date *</label>
                  <Input id="release-start" type="date" value={values.start_date} onChange={setField('start_date')} required />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="release-target" className="text-xs font-medium text-slate-600">Planned date *</label>
                  <Input id="release-target" type="date" value={values.target_date} onChange={setField('target_date')} required />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="release-status" className="text-xs font-medium text-slate-600">Status</label>
                  <select
                    id="release-status"
                    value={values.status}
                    onChange={setField('status')}
                    className="w-full h-10 rounded-md border border-slate-200 bg-white px-3 text-sm"
                  >
                    <option value="planned">Planned</option>
                    <option value="in_progress">In progress</option>
                    <option value="released">Released</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="release-team" className="text-xs font-medium text-slate-600">Team</label>
                  <select
                    id="release-team"
                    value={values.team}
                    onChange={setField('team')}
                    className="w-full h-10 rounded-md border border-slate-200 bg-white px-3 text-sm"
                  >
                    <option value="">No team</option>
                    {teams.map((team) => (
                      <option key={team.id} value={team.id}>{team.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="release-description" className="text-xs font-medium text-slate-600">Description</label>
                <Textarea id="release-description" value={values.description} onChange={setField('description')} rows={3} />
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="milestone-title" className="text-xs font-medium text-slate-600">Title *</label>
                  <Input id="milestone-title" value={values.title} onChange={setField('title')} maxLength={100} required placeholder="Beta launch" />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="milestone-date" className="text-xs font-medium text-slate-600">Target date *</label>
                  <Input id="milestone-date" type="date" value={values.target_date} onChange={setField('target_date')} required />
                </div>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="milestone-release" className="text-xs font-medium text-slate-600">Release</label>
                <select
                  id="milestone-release"
                  value={values.release}
                  onChange={setField('release')}
                  className="w-full h-10 rounded-md border border-slate-200 bg-white px-3 text-sm"
                >
                  <option value="">No release</option>
                  {releases.map((release) => (
                    <option key={release.id} value={release.id}>{release.name} (v{release.version})</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="milestone-description" className="text-xs font-medium text-slate-600">Description</label>
                <Textarea id="milestone-description" value={values.description} onChange={setField('description')} rows={3} />
              </div>
            </>
          )}

          {renderFeatureChecklist()}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving} className="bg-blue-600 hover:bg-blue-700 text-white">
              {saving ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </form>
      </div>
    );
  };

  return (
    <div className="relative space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 sm:min-h-[76px]">
        <div>
          <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">Product roadmap</h1>
          <p className="text-sm text-slate-500">Select a release or milestone to see its details.</p>
        </div>
        {canPlan && (
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => onNavigate('releases')}>
              <Flag /> Milestone
            </Button>
            <Button type="button" onClick={() => onNavigate('releases')} className="bg-blue-600 hover:bg-blue-700 text-white">
              <Plus /> Release
            </Button>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-sm text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-lg bg-green-50 border border-green-200 text-sm text-green-800">
          {notice}
        </div>
      )}

      {/* Vista, filtro e legenda */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {renderViewSwitcher()}
          {view === 'timeline' && (
            <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5" role="group" aria-label="Scale">
              {Object.entries(SCALES).map(([key, option]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setScale(key)}
                  aria-pressed={scale === key}
                  className={`px-3 py-1.5 rounded text-sm font-medium ${
                    scale === key ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
          {view === 'timeline' && (
            <div className="inline-flex items-center rounded-md border border-slate-200 bg-white p-0.5" role="group" aria-label="Zoom">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - ZOOM_STEP))}
                disabled={zoom <= MIN_ZOOM}
                aria-label="Zoom out"
                className="p-1.5 rounded text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:hover:bg-transparent"
              >
                <ZoomOut size={14} />
              </button>
              <span className="w-12 text-center text-xs font-medium text-slate-700">{zoom}%</span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + ZOOM_STEP))}
                disabled={zoom >= MAX_ZOOM}
                aria-label="Zoom in"
                className="p-1.5 rounded text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:hover:bg-transparent"
              >
                <ZoomIn size={14} />
              </button>
            </div>
          )}
          {teamOptions.length > 0 && (
            <select
              aria-label="Filter by team"
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
              className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm"
            >
              <option value="all">All teams</option>
              {teamOptions.map((team) => (
                <option key={team.id} value={team.id}>{team.name}</option>
              ))}
              <option value="none">No team</option>
            </select>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
          {Object.entries(STATUS_STYLES).map(([key, style]) => (
            <span key={key} className="flex items-center gap-1.5">
              <span className={`w-3 h-3 rounded-sm ${style.bar}`} /> {style.label}
            </span>
          ))}
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rotate-45 bg-amber-500" /> Milestone
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-px h-3 bg-red-400" /> Today
          </span>
          {['on_track', 'at_risk', 'late'].map((key) => (
            <span key={key} className="flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${HEALTH_STYLES[key].dot}`} /> {HEALTH_STYLES[key].label}
            </span>
          ))}
          <span className="flex items-center gap-1.5">
            <span className="w-4 h-2.5 rounded-sm border border-dashed border-amber-400 bg-amber-100" /> Projected delay
          </span>
        </div>
      </div>

      {visibleReleases.length === 0 && visibleMilestones.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-10 text-center">
          <p className="font-semibold text-slate-900">No releases planned yet</p>
          <p className="text-sm text-slate-500 mt-1">
            {canPlan
              ? 'Create the first release with "Release" and add approved feature requests to it.'
              : 'The product team has not published any release on the roadmap yet.'}
          </p>
          <Button type="button" variant="outline" onClick={() => onNavigate('backlog')} className="mt-4">
            Go to Backlog
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <div className="lg:col-span-2">{view === 'timeline' ? renderTimeline() : renderList()}</div>
          <div>
            {selectedRelease ? (
              renderReleasePanel(selectedRelease)
            ) : selectedMilestone ? (
              renderMilestonePanel(selectedMilestone)
            ) : (
              <div className="bg-white rounded-xl border border-dashed border-slate-300 p-6 text-sm text-slate-500 text-center">
                Select a release or milestone to see its details.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Simulador de velocidade (P15): só muda as projeções no ecrã, nada é guardado */}
      {releases.length > 0 && (
        <section className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Simulate velocity impact</h2>
          <div className="flex flex-wrap items-center gap-4">
            <label htmlFor="roadmap-velocity" className="text-xs font-medium text-slate-600">
              Team velocity (points per sprint)
            </label>
            <span className="text-xs text-slate-400">{MIN_VELOCITY}</span>
            <input
              id="roadmap-velocity"
              type="range"
              min={MIN_VELOCITY}
              max={MAX_VELOCITY}
              step={1}
              value={velocity}
              onChange={(e) => setVelocity(Number(e.target.value))}
              className="w-64 accent-blue-600"
            />
            <span className="text-xs text-slate-400">{MAX_VELOCITY}</span>
            <span className="w-16 text-sm font-semibold text-slate-900">{velocity} pts</span>
            <Button
              type="button"
              variant="outline"
              onClick={() => setVelocity(NORMAL_VELOCITY)}
              disabled={velocity === NORMAL_VELOCITY}
            >
              Reset to {NORMAL_VELOCITY}
            </Button>
          </div>
          <p className="text-xs text-slate-500">
            Normal velocity is {NORMAL_VELOCITY} points. Lower values push projected dates out; nothing is saved.
          </p>
        </section>
      )}

      {form && renderForm()}
    </div>
  );
}