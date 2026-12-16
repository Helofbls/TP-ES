import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import CodeTraceabilityView from './CodeTraceabilityView';

const API_BASE_URL = 'http://localhost:8000/api';
const API_STORIES_URL = `${API_BASE_URL}/user-stories/`;
const API_REQUESTS_URL = `${API_BASE_URL}/requests/`;

const TEAM_ROLES = ['developer', 'product_owner', 'scrum_master'];
const MANAGER_ROLES = ['product_owner', 'scrum_master'];
// Só pedidos já aceites pela equipa podem ter user stories (a mesma regra do backend)
const STORY_REQUEST_STATUSES = ['approved', 'planned', 'in_progress', 'completed'];
const POINTS = [1, 2, 3, 5, 8, 13, 21];

const STATUS_OPTIONS = [
  { value: 'todo', label: 'To do', chip: 'bg-slate-100 text-slate-700 border-slate-200' },
  { value: 'in_progress', label: 'In progress', chip: 'bg-blue-50 text-blue-700 border-blue-200' },
  { value: 'done', label: 'Done', chip: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
];

const EMPTY_DRAFT = { role: '', goal: '', benefit: '', status: 'todo', story_points: '', criteria: [] };

const toList = (data) => (Array.isArray(data) ? data : data?.results || []);

// Lê a primeira mensagem de erro que o Django REST devolve
const extractError = (data, fallback) => {
  if (!data || typeof data !== 'object') return fallback;
  if (typeof data.detail === 'string') return data.detail;
  const first = Object.values(data)[0];
  if (Array.isArray(first)) return typeof first[0] === 'string' ? first[0] : fallback;
  if (typeof first === 'string') return first;
  return fallback;
};

// Chave local para cada critério, para o React os distinguir mesmo antes de terem id
let criterionKey = 0;
const withKey = (criterion) => ({ ...criterion, key: `c${(criterionKey += 1)}` });

const draftFromStory = (story) => ({
  role: story.role,
  goal: story.goal,
  benefit: story.benefit || '',
  status: story.status,
  story_points: story.story_points ?? '',
  criteria: story.criteria.map(withKey),
});

function StatusChip({ status }) {
  const option = STATUS_OPTIONS.find((item) => item.value === status) || STATUS_OPTIONS[0];
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-xs font-medium ${option.chip}`}>
      {option.label}
    </span>
  );
}

const storySentence = (story) =>
  `As a ${story.role}, I want ${story.goal}${story.benefit ? `, so that ${story.benefit}` : ''}.`;

export default function UserStoriesPage({ initialRequestId = null, initialStoryId = null }) {
  const { token, user } = useAuth();
  const isTeam = Boolean(user?.is_admin || TEAM_ROLES.includes(user?.role));
  // Criar, editar e apagar: Product Owner, Scrum Master ou admin. Developers só mudam estado e critérios.
  const canManage = Boolean(user?.is_admin || MANAGER_ROLES.includes(user?.role));

  const [requests, setRequests] = useState([]);
  const [requestId, setRequestId] = useState(initialRequestId ? String(initialRequestId) : '');
  const [stories, setStories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [showTraceability, setShowTraceability] = useState(false);
  const [pendingStoryId, setPendingStoryId] = useState(initialStoryId);
  const [selectedId, setSelectedId] = useState(null); // id da story, ou 'new'
  const [draft, setDraft] = useState(null);
  const [newCriterion, setNewCriterion] = useState('');
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmCriterionKey, setConfirmCriterionKey] = useState(null);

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

  // Pedidos que podem ter stories
  useEffect(() => {
    if (!token || !isTeam) {
      setLoading(false);
      return;
    }
    apiFetch(API_REQUESTS_URL)
      .then((data) => {
        const list = toList(data).filter((item) => STORY_REQUEST_STATUSES.includes(item.status));
        setRequests(list);
        setRequestId((current) => current || (list[0] ? String(list[0].id) : ''));
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [token, isTeam, apiFetch]);

  const loadStories = useCallback(
    async (id) => {
      try {
        setStories(toList(await apiFetch(`${API_STORIES_URL}?request=${id}`)));
      } catch (err) {
        setError(err.message);
      }
    },
    [apiFetch]
  );

  // Sempre que muda o pedido escolhido
  useEffect(() => {
    setSelectedId(null);
    setDraft(null);
    setConfirmDelete(false);
    if (requestId) loadStories(requestId);
    else setStories([]);
  }, [requestId, loadStories]);

  // Abre automaticamente a story escolhida a partir de "Open the full user story"
  useEffect(() => {
    if (!pendingStoryId || !stories.length) return;
    const match = stories.find((story) => story.id === pendingStoryId);
    if (match) {
      setSelectedId(match.id);
      setDraft(draftFromStory(match));
      setNewCriterion('');
      setConfirmDelete(false);
      setError('');
      setPendingStoryId(null);
    }
  }, [pendingStoryId, stories]);

  // A mensagem de sucesso desaparece sozinha
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(''), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  const selectedStory = stories.find((story) => story.id === selectedId) || null;
  const selectedRequest = requests.find((item) => String(item.id) === requestId) || null;

  const openStory = (story) => {
    setSelectedId(story.id);
    setDraft(draftFromStory(story));
    setNewCriterion('');
    setConfirmDelete(false);
    setError('');
  };

  const openNewStory = () => {
    setSelectedId('new');
    setDraft({ ...EMPTY_DRAFT });
    setNewCriterion('');
    setConfirmDelete(false);
    setError('');
  };

  const closeEditor = () => {
    setSelectedId(null);
    setDraft(null);
  };

  const replaceStory = (updated) =>
    setStories((prev) => prev.map((story) => (story.id === updated.id ? updated : story)));

  const setField = (field) => (e) => {
    const value = e.target.value;
    setDraft((prev) => ({ ...prev, [field]: value }));
  };

  // ---- Ações ----
  const handleSuggest = async () => {
    if (!requestId || suggesting) return;
    setSuggesting(true);
    setError('');
    try {
      const created = await apiFetch(`${API_STORIES_URL}suggest/`, {
        method: 'POST',
        body: JSON.stringify({ request: Number(requestId) }),
      });
      setStories((prev) => [...prev, ...created]);
      setNotice(`${created.length} suggested stories added. Review and edit them before using.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSuggesting(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!draft || saving) return;
    setSaving(true);
    setError('');
    const payload = {
      feature_request: Number(requestId),
      role: draft.role,
      goal: draft.goal,
      benefit: draft.benefit,
      status: draft.status,
      story_points: draft.story_points === '' ? null : Number(draft.story_points),
      criteria: draft.criteria.map(({ id, text, is_met: isMet }) => (id ? { id, text, is_met: isMet } : { text, is_met: isMet })),
    };
    try {
      const isNew = selectedId === 'new';
      const saved = await apiFetch(isNew ? API_STORIES_URL : `${API_STORIES_URL}${selectedId}/`, {
        method: isNew ? 'POST' : 'PATCH',
        body: JSON.stringify(payload),
      });
      if (isNew) setStories((prev) => [...prev, saved]);
      else replaceStory(saved);
      setSelectedId(saved.id);
      setDraft(draftFromStory(saved));
      setNotice(`${saved.code} saved.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedStory) return;
    setError('');
    try {
      await apiFetch(`${API_STORIES_URL}${selectedStory.id}/`, { method: 'DELETE' });
      setStories((prev) => prev.filter((story) => story.id !== selectedStory.id));
      setNotice(`${selectedStory.code} deleted.`);
      closeEditor();
    } catch (err) {
      setError(err.message);
    } finally {
      setConfirmDelete(false);
    }
  };

  // Developers: o estado guarda logo (não há botão Save para eles)
  const handleStatusChange = async (e) => {
    const value = e.target.value;
    setDraft((prev) => ({ ...prev, status: value }));
    if (canManage || !selectedStory) return;
    setError('');
    try {
      const updated = await apiFetch(`${API_STORIES_URL}${selectedStory.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ status: value }),
      });
      replaceStory(updated);
      setNotice(`${updated.code} moved to ${updated.status_label}.`);
    } catch (err) {
      setError(err.message);
      setDraft((prev) => ({ ...prev, status: selectedStory.status }));
    }
  };

  const toggleCriterion = async (criterion) => {
    const isMet = !criterion.is_met;
    setDraft((prev) => ({
      ...prev,
      criteria: prev.criteria.map((item) => (item.key === criterion.key ? { ...item, is_met: isMet } : item)),
    }));
    // Quem gere guarda com o botão Save; os developers guardam logo
    if (canManage || !selectedStory || !criterion.id) return;
    setError('');
    try {
      const updated = await apiFetch(`${API_STORIES_URL}${selectedStory.id}/criteria/${criterion.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ is_met: isMet }),
      });
      replaceStory(updated);
    } catch (err) {
      setError(err.message);
      setDraft(draftFromStory(selectedStory));
    }
  };

  const updateCriterionText = (key, text) =>
    setDraft((prev) => ({
      ...prev,
      criteria: prev.criteria.map((item) => (item.key === key ? { ...item, text } : item)),
    }));

  const removeCriterion = (key) => {
    setDraft((prev) => ({ ...prev, criteria: prev.criteria.filter((item) => item.key !== key) }));
    setConfirmCriterionKey(null);
  };

  const addCriterion = () => {
    const text = newCriterion.trim();
    if (!text) return;
    setDraft((prev) => ({ ...prev, criteria: [...prev.criteria, withKey({ text, is_met: false })] }));
    setNewCriterion('');
  };

  // ---- Ecrã ----
  if (!isTeam) {
    return (
      <div className="max-w-3xl mx-auto bg-white rounded-xl border border-slate-200 shadow-sm p-10 text-center">
        <p className="font-semibold text-slate-900">User stories are only available to the product team</p>
        <p className="text-sm text-slate-500 mt-1">You can follow your requests in Feature Requests and on the Roadmap.</p>
      </div>
    );
  }

  if (loading) {
    return <div className="text-sm text-slate-500">A carregar user stories...</div>;
  }

  if (showTraceability) {
    return (
      <CodeTraceabilityView
        initialStoryId={selectedId && selectedId !== 'new' ? selectedId : stories[0]?.id ?? null}
        onBack={() => setShowTraceability(false)}
        onOpenFullStory={(storyDetail) => {
          setShowTraceability(false);
          setPendingStoryId(storyDetail.id);
          if (storyDetail.feature_request_id && String(storyDetail.feature_request_id) !== String(requestId)) {
            setRequestId(String(storyDetail.feature_request_id));
          }
        }}
      />
    );
  }

  const metCount = draft ? draft.criteria.filter((item) => item.is_met).length : 0;

  const renderEditor = () => (
    <form onSubmit={handleSave} className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-slate-500">{selectedStory ? selectedStory.code : 'New story'}</p>
          <h2 className="text-lg font-semibold text-slate-900">{canManage ? 'Edit story' : 'Story details'}</h2>
        </div>
        <button
          type="button"
          onClick={closeEditor}
          aria-label="Close"
          className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"
        >
          <X size={18} />
        </button>
      </div>

      {/* As a … / I want … / So that … */}
      <div className="space-y-3">
        <div className="space-y-1.5">
          <label htmlFor="story-role" className="text-xs font-medium text-slate-600">As a… *</label>
          <Input id="story-role" value={draft.role} onChange={setField('role')} readOnly={!canManage} required maxLength={100} placeholder="manager" />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="story-goal" className="text-xs font-medium text-slate-600">I want… *</label>
          <Input id="story-goal" value={draft.goal} onChange={setField('goal')} readOnly={!canManage} required maxLength={255} placeholder="to export a report as PDF" />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="story-benefit" className="text-xs font-medium text-slate-600">So that…</label>
          <Input id="story-benefit" value={draft.benefit} onChange={setField('benefit')} readOnly={!canManage} maxLength={255} placeholder="I can share it" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label htmlFor="story-status" className="text-xs font-medium text-slate-600">Status</label>
          <select
            id="story-status"
            value={draft.status}
            onChange={handleStatusChange}
            className="w-full h-10 rounded-md border border-slate-200 bg-white px-3 text-sm"
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="story-points" className="text-xs font-medium text-slate-600">Story points</label>
          <select
            id="story-points"
            value={draft.story_points}
            onChange={setField('story_points')}
            disabled={!canManage}
            className="w-full h-10 rounded-md border border-slate-200 bg-white px-3 text-sm disabled:bg-slate-50"
          >
            <option value="">Not estimated</option>
            {POINTS.map((points) => (
              <option key={points} value={points}>{points}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Critérios de aceitação */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Acceptance criteria{' '}
          <span className="normal-case font-normal">
            ({metCount} of {draft.criteria.length} met)
          </span>
        </h3>
        {draft.criteria.length === 0 && <p className="text-sm text-slate-500">No acceptance criteria yet.</p>}
        <ul className="space-y-2">
          {draft.criteria.map((criterion, index) => (
            <li key={criterion.key} className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={criterion.is_met}
                onChange={() => toggleCriterion(criterion)}
                aria-label={`Criterion ${index + 1} met`}
                className="mt-3"
              />
              {canManage ? (
                <Input
                  value={criterion.text}
                  onChange={(e) => updateCriterionText(criterion.key, e.target.value)}
                  aria-label={`Criterion ${index + 1}`}
                  maxLength={300}
                  className="flex-1"
                />
              ) : (
                <p className={`flex-1 text-sm py-2 ${criterion.is_met ? 'text-slate-400 line-through' : 'text-slate-700'}`}>
                  {criterion.text}
                </p>
              )}
              {canManage &&
                (confirmCriterionKey === criterion.key ? (
                  <div className="flex items-center gap-1.5 pt-1.5 shrink-0">
                    <span className="text-xs text-slate-600">Remove?</span>
                    <button
                      type="button"
                      onClick={() => removeCriterion(criterion.key)}
                      className="px-2 py-1 rounded text-xs font-medium text-white bg-red-600 hover:bg-red-700"
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmCriterionKey(null)}
                      className="px-2 py-1 rounded text-xs font-medium text-slate-600 hover:bg-slate-100"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmCriterionKey(criterion.key)}
                    aria-label={`Remove criterion ${index + 1}`}
                    className="p-2 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                  >
                    <X size={16} />
                  </button>
                ))}
            </li>
          ))}
        </ul>
        {canManage && (
          <div className="flex gap-2">
            <Input
              value={newCriterion}
              onChange={(e) => setNewCriterion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCriterion();
                }
              }}
              placeholder="Given … when … then …"
              aria-label="New acceptance criterion"
              maxLength={300}
            />
            <Button type="button" variant="outline" onClick={addCriterion}>
              Add
            </Button>
          </div>
        )}
      </div>

      {/* Rastreabilidade: pedido → story → release */}
      {selectedStory && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Traceability</h3>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2 py-1 rounded bg-slate-100 text-slate-700">Request: {selectedStory.feature_request_title}</span>
            <ArrowRight size={14} className="text-slate-400" />
            <span className="px-2 py-1 rounded bg-blue-50 text-blue-700">{selectedStory.code}</span>
            <ArrowRight size={14} className="text-slate-400" />
            <span className="px-2 py-1 rounded bg-slate-100 text-slate-700">
              {selectedStory.release
                ? `${selectedStory.release.name} (v${selectedStory.release.version})`
                : 'Not in a release yet'}
            </span>
          </div>
        </div>
      )}

      {canManage && (
        <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200">
          {selectedStory ? (
            confirmDelete ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-600">Delete story?</span>
                <button
                  type="button"
                  onClick={handleDelete}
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
              <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)} className="text-slate-500 hover:text-red-600">
                <Trash2 /> Delete story
              </Button>
            )
          ) : (
            <span />
          )}
          <Button type="submit" disabled={saving} className="bg-blue-600 hover:bg-blue-700 text-white">
            {saving ? 'Saving...' : 'Save story'}
          </Button>
        </div>
      )}
    </form>
  );

  return (
    <div className="relative space-y-6">
      <div>
        <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">User stories</h1>
        <p className="text-sm text-slate-500">Generated from a feature request, then refined by the team.</p>
        <button
          type="button"
          onClick={() => setShowTraceability(true)}
          className="mt-2 inline-flex h-7 items-center rounded-full bg-[#e8ecfb] px-3 text-sm font-medium text-[#1f3ba8] hover:bg-[#dbe2f9]"
        >
          <span>
            Code traceability →
          </span>
        </button>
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

      {requests.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-10 text-center">
          <p className="font-semibold text-slate-900">No approved requests yet</p>
          <p className="text-sm text-slate-500 mt-1">
            User stories are written for requests that the team has approved.
          </p>
          <p className="text-sm text-slate-500 mt-1">
            Open a request in <strong>Feature Requests</strong> and change its status to <strong>Approved</strong>
            {' '}(or Planned / In progress) to start writing its stories here.
          </p>
        </div>
      ) : (
        <>
          {/* Pedido escolhido e ações */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1 space-y-1.5">
              <label htmlFor="story-request" className="text-xs font-medium text-slate-600">Request</label>
              <select
                id="story-request"
                value={requestId}
                onChange={(e) => setRequestId(e.target.value)}
                className="w-full h-10 rounded-md border border-slate-200 bg-white px-3 text-sm"
              >
                {requests.map((item) => (
                  <option key={item.id} value={item.id}>{item.title}</option>
                ))}
              </select>
            </div>
            {canManage && (
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={handleSuggest} disabled={suggesting}>
                  <Sparkles /> {suggesting ? 'Suggesting...' : 'Suggest stories'}
                </Button>
                <Button type="button" onClick={openNewStory} className="bg-blue-600 hover:bg-blue-700 text-white">
                  <Plus /> Add story manually
                </Button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
            {/* Lista de stories do pedido */}
            <section className="lg:col-span-2 space-y-3">
              <h2 className="text-sm font-semibold text-slate-700">
                Stories ({stories.length}){selectedRequest ? ` · ${selectedRequest.title}` : ''}
              </h2>
              {stories.length === 0 ? (
                <div className="bg-white rounded-xl border border-dashed border-slate-300 p-6 text-sm text-slate-500 text-center">
                  No stories for this request yet.
                  {canManage && ' Use "Suggest stories" or add one manually.'}
                </div>
              ) : (
                stories.map((story) => (
                  <button
                    key={story.id}
                    type="button"
                    onClick={() => openStory(story)}
                    className={`w-full text-left bg-white rounded-xl border p-4 space-y-2 hover:border-blue-300 ${
                      selectedId === story.id ? 'border-blue-500 ring-1 ring-blue-200' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-700">{story.code}</span>
                      {story.is_suggested && (
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded">
                          Suggested
                        </span>
                      )}
                      <span className="ml-auto flex items-center gap-2">
                        {story.story_points && <span className="text-xs text-slate-500">{story.story_points} pts</span>}
                        <StatusChip status={story.status} />
                      </span>
                    </div>
                    <p className="text-sm text-slate-700">{storySentence(story)}</p>
                    <p className="text-xs text-slate-500">
                      {story.criteria.filter((item) => item.is_met).length} of {story.criteria.length} criteria met
                    </p>
                  </button>
                ))
              )}
            </section>

            {/* Editor */}
            <div className="lg:col-span-3">
              {draft ? (
                renderEditor()
              ) : (
                <div className="bg-white rounded-xl border border-dashed border-slate-300 p-6 text-sm text-slate-500 text-center">
                  Select a story to see its details.
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}