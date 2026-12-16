import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Plus, Trash2, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import BacklogSearchSection from './BacklogSearchSection';

const API_BASE_URL = 'http://localhost:8000/api';
const API_TEAMS_URL = `${API_BASE_URL}/teams/`;
const API_SPRINTS_URL = `${API_BASE_URL}/sprints/`;
const API_STORIES_URL = `${API_BASE_URL}/user-stories/`;

const TEAM_ROLES = ['developer', 'product_owner', 'scrum_master'];
const MANAGER_ROLES = ['product_owner', 'scrum_master'];
// Só pedidos já aceites podem ter user stories (a mesma regra do backend)
const STORY_REQUEST_STATUSES = ['approved', 'planned', 'in_progress', 'completed'];
const POINTS = [1, 2, 3, 5, 8, 13, 21];
const EMPTY_STORY = { feature_request: '', role: 'user', goal: '', story_points: '', target: 'backlog' };

const COLUMNS = [
  { value: 'todo', label: 'To do' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'done', label: 'Done' },
];

const SPRINT_STATUS = {
  planned: { label: 'Planned', chip: 'bg-slate-100 text-slate-700 border-slate-200' },
  active: { label: 'Active', chip: 'bg-blue-50 text-blue-700 border-blue-200' },
  closed: { label: 'Closed', chip: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
};

const toList = (data) => (Array.isArray(data) ? data : data?.results || []);

const extractError = (data, fallback) => {
  if (!data || typeof data !== 'object') return fallback;
  if (typeof data.detail === 'string') return data.detail;
  const first = Object.values(data)[0];
  if (Array.isArray(first)) return typeof first[0] === 'string' ? first[0] : fallback;
  if (typeof first === 'string') return first;
  return fallback;
};

const parseDate = (value) => new Date(`${value}T00:00:00`);
const toIso = (date) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
const addDays = (value, days) => {
  const date = parseDate(value);
  date.setDate(date.getDate() + days);
  return toIso(date);
};
const formatDate = (value) => parseDate(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

const pickDefaultSprint = (sprints) =>
  sprints.find((s) => s.status === 'active') || sprints.find((s) => s.status === 'planned') || sprints[sprints.length - 1];

const newSprintForm = (sprints) => {
  const last = sprints[sprints.length - 1];
  const today = toIso(new Date());
  const start = last && addDays(last.end_date, 1) > today ? addDays(last.end_date, 1) : today;
  return { name: `Sprint ${sprints.length + 1}`, goal: '', start_date: start, end_date: addDays(start, 13), capacity_points: 30 };
};

const pointsOf = (stories) => stories.reduce((sum, story) => sum + (story.story_points || 0), 0);

function StoryCard({ story, children }) {
  return (
    <div className="bg-white rounded-lg border border-slate-200 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
        <span className="font-medium">{story.code}</span>
        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
          {story.story_points ? `${story.story_points} pts` : 'No points'}
        </span>
      </div>
      <p className="text-sm text-slate-900">I want {story.goal}</p>
      <p className="text-xs text-slate-500 truncate">{story.feature_request_title}</p>
      {children}
    </div>
  );
}

export default function BacklogPage() {
  const { token, user } = useAuth();
  const isTeam = Boolean(user?.is_admin || TEAM_ROLES.includes(user?.role));

  const [backlogTab, setBacklogTab] = useState('search');
  const [teams, setTeams] = useState([]);
  const [teamId, setTeamId] = useState('');
  const [sprints, setSprints] = useState([]);
  const [sprintId, setSprintId] = useState('');
  const [stories, setStories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [teamRequests, setTeamRequests] = useState([]); // pedidos atribuídos à equipa
  const [storyForm, setStoryForm] = useState(null); // formulário de nova story

  const apiFetch = useCallback(
    async (url, options = {}) => {
      const response = await fetch(url, {
        ...options,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(options.headers || {}) },
      });
      const data = response.status === 204 ? null : await response.json().catch(() => null);
      if (!response.ok) throw new Error(extractError(data, 'Ocorreu um erro. Tenta novamente.'));
      return data;
    },
    [token]
  );

  useEffect(() => {
    if (!token || !isTeam) {
      setLoading(false);
      return;
    }
    apiFetch(API_TEAMS_URL)
      .then((data) => {
        const list = toList(data);
        setTeams(list);
        setTeamId((current) => current || (list[0] ? String(list[0].id) : ''));
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [token, isTeam, apiFetch]);

  useEffect(() => {
    setForm(null);
    setConfirmDelete(false);
    if (!teamId) return;
    Promise.all([apiFetch(`${API_SPRINTS_URL}?team=${teamId}`), apiFetch(`${API_STORIES_URL}?team=${teamId}`)])
      .then(([sprintData, storyData]) => {
        const sprintList = toList(sprintData);
        setSprints(sprintList);
        setSprintId(sprintList.length ? String(pickDefaultSprint(sprintList).id) : '');
        setStories(toList(storyData));
      })
      .catch((err) => setError(err.message));
  }, [teamId, apiFetch]);

  // Criar stories: PO, SM ou admin (a mesma regra da página User Stories)
  const canCreateStory = Boolean(user?.is_admin || MANAGER_ROLES.includes(user?.role));

  // Pedidos da equipa, para escolher a que pedido pertence a story nova
  useEffect(() => {
    setStoryForm(null);
    if (!teamId || !canCreateStory) return;
    apiFetch(`${API_TEAMS_URL}${teamId}/assigned-requests/`)
      .then((data) => setTeamRequests(toList(data).filter((item) => STORY_REQUEST_STATUSES.includes(item.status))))
      .catch(() => setTeamRequests([]));
  }, [teamId, canCreateStory, apiFetch]);

  const team = teams.find((item) => String(item.id) === teamId);
  const canPlan = Boolean(user?.is_admin || MANAGER_ROLES.includes(user?.role) || (team && team.owner === user?.id));

  const sprint = sprints.find((item) => String(item.id) === sprintId);
  const backlog = stories.filter((story) => !story.sprint && story.status !== 'done');
  const sprintStories = sprint ? stories.filter((story) => story.sprint === sprint.id) : [];
  const committed = pointsOf(sprintStories);
  const donePoints = pointsOf(sprintStories.filter((story) => story.status === 'done'));

  const patchStory = async (story, changes) => {
    setError('');
    try {
      const updated = await apiFetch(`${API_STORIES_URL}${story.id}/`, { method: 'PATCH', body: JSON.stringify(changes) });
      setStories((prev) => prev.map((item) => (item.id === story.id ? updated : item)));
    } catch (err) {
      setError(err.message);
    }
  };

  const moveStatus = (story, step) => {
    const index = COLUMNS.findIndex((column) => column.value === story.status);
    const next = COLUMNS[index + step];
    if (next) patchStory(story, { status: next.value });
  };

  const handleCreateStory = async (event) => {
    event.preventDefault();
    setError('');
    try {
      const created = await apiFetch(API_STORIES_URL, {
        method: 'POST',
        body: JSON.stringify({
          // Se os pedidos chegaram depois de abrir o formulário, usa o primeiro (o que o select mostra)
          feature_request: Number(storyForm.feature_request || teamRequests[0]?.id),
          role: storyForm.role,
          goal: storyForm.goal,
          story_points: storyForm.story_points === '' ? null : Number(storyForm.story_points),
          sprint: storyForm.target === 'sprint' && sprint ? sprint.id : null,
        }),
      });
      setStories((prev) => [...prev, created]);
      setStoryForm(null);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateSprint = async (event) => {
    event.preventDefault();
    setError('');
    try {
      const created = await apiFetch(API_SPRINTS_URL, {
        method: 'POST',
        body: JSON.stringify({ ...form, team: Number(teamId), capacity_points: Number(form.capacity_points) || 0 }),
      });
      setSprints((prev) => [...prev, created].sort((a, b) => a.start_date.localeCompare(b.start_date)));
      setSprintId(String(created.id));
      setForm(null);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteSprint = async () => {
    setError('');
    try {
      await apiFetch(`${API_SPRINTS_URL}${sprint.id}/`, { method: 'DELETE' });
      setStories((prev) => prev.map((story) => (story.sprint === sprint.id ? { ...story, sprint: null, sprint_name: null } : story)));
      const rest = sprints.filter((item) => item.id !== sprint.id);
      setSprints(rest);
      setSprintId(rest.length ? String(pickDefaultSprint(rest).id) : '');
      setConfirmDelete(false);
    } catch (err) {
      setError(err.message);
    }
  };

  if (!isTeam) {
    return (
      <div className="max-w-3xl mx-auto bg-white rounded-xl border border-slate-200 shadow-sm p-10 text-center">
        <p className="font-semibold text-slate-900">The backlog is only available to the product team</p>
        <p className="text-sm text-slate-500 mt-1">You can follow your requests in Feature Requests and on the Roadmap.</p>
      </div>
    );
  }

  const capacityPct = sprint && sprint.capacity_points ? Math.round((committed / sprint.capacity_points) * 100) : 0;
  const overCapacity = sprint && committed > sprint.capacity_points;

  const tabs = (
      <div className="border-b border-slate-200 flex gap-6">
        <button
          type="button"
          onClick={() => setBacklogTab('search')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
            backlogTab === 'search'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Search & filters
        </button>
        <button
          type="button"
          onClick={() => setBacklogTab('sprints')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
            backlogTab === 'sprints'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Sprint board
        </button>
      </div>
  );

  return (
    <div className="relative space-y-5">
      {backlogTab === 'search' ? (
        <BacklogSearchSection tabs={tabs} />
      ) : loading ? (
        <>
          <div>
            <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">Backlog & sprints</h1>
            <p className="text-sm text-slate-500">Move user stories from the product backlog into a sprint and track them on the board.</p>
          </div>
          {tabs}
          <div className="text-sm text-slate-500">A carregar backlog...</div>
        </>
      ) : !teams.length ? (
        <>
          <div>
            <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">Backlog & sprints</h1>
            <p className="text-sm text-slate-500">Move user stories from the product backlog into a sprint and track them on the board.</p>
          </div>
          {tabs}
          <div className="max-w-3xl mx-auto bg-white rounded-xl border border-slate-200 shadow-sm p-10 text-center">
            <p className="font-semibold text-slate-900">You are not in any team yet</p>
            <p className="text-sm text-slate-500 mt-1">Create or join a team in Team workspace to plan sprints.</p>
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">Backlog & sprints</h1>
              <p className="text-sm text-slate-500">Move user stories from the product backlog into a sprint and track them on the board.</p>
            </div>
            <label className="text-sm text-slate-600">
              Team{' '}
              <select
                aria-label="Team"
                value={teamId}
                onChange={(event) => setTeamId(event.target.value)}
                className="ml-1 h-9 rounded-md border border-slate-200 bg-white px-2 text-sm"
              >
                {teams.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </label>
          </div>

          {tabs}

          {error && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

          <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
            <section className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-slate-900">Product backlog</h2>
                <span className="text-xs text-slate-500">{backlog.length} stories · {pointsOf(backlog)} pts</span>
              </div>
              {canCreateStory && !storyForm && (
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full"
                  onClick={() =>
                    setStoryForm({ ...EMPTY_STORY, feature_request: teamRequests[0] ? String(teamRequests[0].id) : '' })
                  }
                >
                  <Plus size={14} /> New story
                </Button>
              )}
              {storyForm && (
                <form onSubmit={handleCreateStory} className="bg-white rounded-lg border border-slate-200 p-3 space-y-2">
                  {teamRequests.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      This team has no approved requests yet. Assign one in the request detail (Assigned team).
                    </p>
                  ) : (
                    <>
                      <label className="block text-xs text-slate-600 space-y-1">
                        <span>Request</span>
                        <select
                          aria-label="Request"
                          value={storyForm.feature_request}
                          onChange={(e) => setStoryForm({ ...storyForm, feature_request: e.target.value })}
                          className="w-full h-9 rounded-md border border-slate-200 bg-white px-2 text-sm"
                        >
                          {teamRequests.map((item) => (
                            <option key={item.id} value={item.id}>{item.title}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-xs text-slate-600 space-y-1">
                        <span>As a</span>
                        <Input value={storyForm.role} onChange={(e) => setStoryForm({ ...storyForm, role: e.target.value })} required />
                      </label>
                      <label className="block text-xs text-slate-600 space-y-1">
                        <span>I want</span>
                        <Input
                          value={storyForm.goal}
                          onChange={(e) => setStoryForm({ ...storyForm, goal: e.target.value })}
                          placeholder="to export the report as PDF"
                          required
                        />
                      </label>
                      <div className="flex gap-2">
                        <label className="flex-1 text-xs text-slate-600 space-y-1">
                          <span>Points</span>
                          <select
                            aria-label="Points"
                            value={storyForm.story_points}
                            onChange={(e) => setStoryForm({ ...storyForm, story_points: e.target.value })}
                            className="w-full h-9 rounded-md border border-slate-200 bg-white px-2 text-sm"
                          >
                            <option value="">—</option>
                            {POINTS.map((n) => (
                              <option key={n} value={n}>{n}</option>
                            ))}
                          </select>
                        </label>
                        <label className="flex-1 text-xs text-slate-600 space-y-1">
                          <span>Add to</span>
                          <select
                            aria-label="Add to"
                            value={storyForm.target}
                            onChange={(e) => setStoryForm({ ...storyForm, target: e.target.value })}
                            className="w-full h-9 rounded-md border border-slate-200 bg-white px-2 text-sm"
                          >
                            <option value="backlog">Backlog</option>
                            {sprint && sprint.status !== 'closed' && <option value="sprint">{sprint.name}</option>}
                          </select>
                        </label>
                      </div>
                    </>
                  )}
                  <div className="flex gap-2">
                    {teamRequests.length > 0 && <Button type="submit" size="sm">Create story</Button>}
                    <Button type="button" size="sm" variant="ghost" onClick={() => setStoryForm(null)}>Cancel</Button>
                  </div>
                </form>
              )}
              {backlog.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No stories waiting. Stories show up here when their request is assigned to this team (request detail → Assigned team) and has user stories.
                </p>
              ) : (
                backlog.map((story) => (
                  <StoryCard key={story.id} story={story}>
                    {canPlan && sprint && sprint.status !== 'closed' && (
                      <Button size="sm" variant="outline" className="w-full" onClick={() => patchStory(story, { sprint: sprint.id })}>
                        Add to {sprint.name} <ArrowRight size={14} />
                      </Button>
                    )}
                  </StoryCard>
                ))
              )}
            </section>

            <section className="space-y-4">
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  {sprints.length > 0 && (
                    <select
                      aria-label="Sprint"
                      value={sprintId}
                      onChange={(event) => {
                        setSprintId(event.target.value);
                        setConfirmDelete(false);
                      }}
                      className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm"
                    >
                      {sprints.map((item) => (
                        <option key={item.id} value={item.id}>{item.name}</option>
                      ))}
                    </select>
                  )}
                  {sprint && (
                    <span className={`px-2 py-0.5 rounded-full border text-xs font-medium ${SPRINT_STATUS[sprint.status].chip}`}>
                      {SPRINT_STATUS[sprint.status].label}
                    </span>
                  )}
                  {sprint && (
                    <span className="text-sm text-slate-500">
                      {formatDate(sprint.start_date)} – {formatDate(sprint.end_date)}
                    </span>
                  )}
                  <div className="ml-auto flex gap-2">
                    {canPlan && !form && (
                      <Button size="sm" onClick={() => setForm(newSprintForm(sprints))}>
                        <Plus size={14} /> New sprint
                      </Button>
                    )}
                    {canPlan && sprint && !confirmDelete && (
                      <Button size="sm" variant="ghost" aria-label="Delete sprint" onClick={() => setConfirmDelete(true)}>
                        <Trash2 size={14} />
                      </Button>
                    )}
                  </div>
                </div>

                {confirmDelete && sprint && (
                  <div className="flex flex-wrap items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                    Delete {sprint.name}? Its stories go back to the backlog.
                    <Button size="sm" variant="outline" onClick={handleDeleteSprint}>Yes, delete</Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>No</Button>
                  </div>
                )}

                {form && (
                  <form onSubmit={handleCreateSprint} className="grid gap-3 sm:grid-cols-2 border-t border-slate-100 pt-3">
                    <label className="text-sm text-slate-600 space-y-1">
                      <span>Name</span>
                      <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
                    </label>
                    <label className="text-sm text-slate-600 space-y-1">
                      <span>Capacity (points)</span>
                      <Input type="number" min="0" value={form.capacity_points} onChange={(e) => setForm({ ...form, capacity_points: e.target.value })} />
                    </label>
                    <label className="text-sm text-slate-600 space-y-1">
                      <span>Start</span>
                      <Input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} required />
                    </label>
                    <label className="text-sm text-slate-600 space-y-1">
                      <span>End</span>
                      <Input type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} required />
                    </label>
                    <label className="text-sm text-slate-600 space-y-1 sm:col-span-2">
                      <span>Sprint goal</span>
                      <Input value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} placeholder="What should this sprint deliver?" />
                    </label>
                    <div className="flex gap-2 sm:col-span-2">
                      <Button type="submit" size="sm">Create sprint</Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setForm(null)}>Cancel</Button>
                    </div>
                  </form>
                )}

                {sprint ? (
                  <>
                    {sprint.goal && <p className="text-sm text-slate-700"><span className="font-medium">Goal:</span> {sprint.goal}</p>}
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-slate-500">
                        <span>Capacity: {committed} / {sprint.capacity_points} pts{overCapacity ? ' — over capacity' : ''}</span>
                        <span>Done: {donePoints} pts</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full ${overCapacity ? 'bg-red-500' : 'bg-blue-600'}`}
                          style={{ width: `${Math.min(capacityPct, 100)}%` }}
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  !form && <p className="text-sm text-slate-500">No sprints yet for this team.{canPlan ? ' Create the first one with "New sprint".' : ''}</p>
                )}
              </div>

              {sprint && (
                <div className="grid gap-3 md:grid-cols-3">
                  {COLUMNS.map((column, index) => {
                    const columnStories = sprintStories.filter((story) => story.status === column.value);
                    return (
                      <div key={column.value} className="bg-slate-50 rounded-xl border border-slate-200 p-3 space-y-2" aria-label={column.label}>
                        <h3 className="text-sm font-semibold text-slate-700">{column.label} ({columnStories.length})</h3>
                        {columnStories.map((story) => (
                          <StoryCard key={story.id} story={story}>
                            <div className="flex items-center gap-1">
                              {index > 0 && (
                                <Button size="sm" variant="ghost" aria-label={`Move ${story.code} back`} onClick={() => moveStatus(story, -1)}>
                                  <ArrowLeft size={14} />
                                </Button>
                              )}
                              {index < COLUMNS.length - 1 && (
                                <Button size="sm" variant="ghost" aria-label={`Move ${story.code} forward`} onClick={() => moveStatus(story, 1)}>
                                  <ArrowRight size={14} />
                                </Button>
                              )}
                              {canPlan && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="ml-auto"
                                  aria-label={`Remove ${story.code} from sprint`}
                                  onClick={() => patchStory(story, { sprint: null })}
                                >
                                  <X size={14} />
                                </Button>
                              )}
                            </div>
                          </StoryCard>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}