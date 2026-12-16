import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckSquare } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';

const API_BASE_URL = 'http://localhost:8000/api';

const COLUMNS = [
  { id: 'todo', label: 'To do' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'in_review', label: 'In review' },
  { id: 'done', label: 'Done' },
];

const STATUS_ORDER = ['todo', 'in_progress', 'in_review', 'done'];

export default function MyWorkPage() {
  const { token } = useAuth();

  const [viewMode, setViewMode] = useState('board'); // 'list' | 'board'
  const [scope, setScope] = useState('assigned_to_me'); // 'assigned_to_me' | 'my_team' | 'unassigned'
  const [onlyMyTasks, setOnlyMyTasks] = useState(false);
  const [previewEmpty, setPreviewEmpty] = useState(false);

  const [workData, setWorkData] = useState({
    user_initials: 'ME',
    sprint: null,
    assigned_to_me: [],
    my_team: [],
    unassigned: [],
  });
  const [loading, setLoading] = useState(true);

  const fetchWork = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/my-work/`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setWorkData(data);
      }
    } catch (err) {
      console.error('Erro ao carregar My Work:', err);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchWork();
  }, [fetchWork]);

  const handleMoveStatus = async (story, direction) => {
    const currentIdx = STATUS_ORDER.indexOf(story.status);
    const nextIdx = direction === 'next' ? currentIdx + 1 : currentIdx - 1;
    if (nextIdx < 0 || nextIdx >= STATUS_ORDER.length) return;

    const nextStatus = STATUS_ORDER[nextIdx];
    try {
      const res = await fetch(`${API_BASE_URL}/my-work/stories/${story.id}/`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        await fetchWork();
      }
    } catch (err) {
      console.error('Erro ao mover tarefa:', err);
    }
  };

  const handleTakeTask = async (storyId) => {
    try {
      const res = await fetch(`${API_BASE_URL}/my-work/stories/${storyId}/`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'take' }),
      });
      if (res.ok) {
        await fetchWork();
      }
    } catch (err) {
      console.error('Erro ao assumir tarefa:', err);
    }
  };

  // Lista filtrada conforme o separador ativo e o avatar ME
  const rawList = previewEmpty ? [] : workData[scope] || [];
  const visibleStories =
    onlyMyTasks && scope === 'my_team'
      ? rawList.filter((item) => item.is_mine)
      : rawList;

  return (
    <div className="relative space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">My Work</h1>
          </div>
          <p className="text-sm text-slate-500">
            Opens on &ldquo;Assigned to me&rdquo; by default.
          </p>
        </div>

        {/* Toggle List / Board */}
        <div className="inline-flex rounded-lg border border-slate-200 bg-white overflow-hidden">
          {[
            { id: 'list', label: 'List' },
            { id: 'board', label: 'Board' },
          ].map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setViewMode(mode.id)}
              className={`px-4 h-9 text-xs font-semibold transition-colors ${
                viewMode === mode.id
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      {/* Barra de filtros e estado */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          {/* Segmented control: Assigned to me | My team | Unassigned */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-white overflow-hidden">
            {[
              { id: 'assigned_to_me', label: 'Assigned to me' },
              { id: 'my_team', label: 'My team' },
              { id: 'unassigned', label: 'Unassigned' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setScope(tab.id)}
                className={`px-3.5 h-9 text-xs font-semibold transition-colors ${
                  scope === tab.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Botão Avatar ME */}
          <button
            type="button"
            onClick={() => setOnlyMyTasks((prev) => !prev)}
            className="flex items-center gap-2.5 text-left group"
          >
            <span
              className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white transition-all ${
                onlyMyTasks
                  ? 'bg-blue-700 ring-2 ring-blue-300'
                  : 'bg-blue-600 group-hover:bg-blue-700'
              }`}
            >
              {workData.user_initials}
            </span>
            <span className="text-xs text-slate-500 group-hover:text-slate-700">
              {onlyMyTasks
                ? 'Showing only your tasks (click to show team)'
                : 'Click your avatar to hide everyone else’s tasks'}
            </span>
          </button>
        </div>

        {/* Badge Sprint + Preview empty state */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="px-3 py-1.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
            {workData.sprint
              ? `${workData.sprint.name} · ${workData.sprint.days_left} days left`
              : 'No active sprint'}
          </span>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPreviewEmpty((prev) => !prev)}
            className={`text-xs ${
              previewEmpty ? 'border-blue-600 text-blue-600 bg-blue-50' : 'bg-white'
            }`}
          >
            {previewEmpty ? 'Exit empty preview' : 'Preview empty state'}
          </Button>
        </div>
      </div>

      {/* Estado vazio */}
      {!loading && visibleStories.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <CheckSquare size={20} />
          </div>
          <h2 className="text-base font-semibold text-slate-900">
            {scope === 'unassigned'
              ? 'No unassigned tasks available'
              : 'No tasks in this view right now'}
          </h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            {previewEmpty
              ? 'You are previewing the empty state. Click "Exit empty preview" to restore your board.'
              : 'Check the "Unassigned" tab to pick up open user stories or create stories in User Stories.'}
          </p>
          {scope !== 'unassigned' && !previewEmpty && (
            <div className="pt-1">
              <Button size="sm" onClick={() => setScope('unassigned')}>
                Browse unassigned tasks
              </Button>
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-4 pt-2">
            <button
              type="button"
              onClick={() => {
                setPreviewEmpty(false);
                setScope('unassigned');
              }}
              className="text-sm font-medium text-blue-700 hover:underline"
            >
              Take a task
            </button>
            <a href="#backlog" className="text-sm font-medium text-blue-700 hover:underline">
              Open backlog
            </a>
            <a href="#team" className="text-sm font-medium text-blue-700 hover:underline">
              Contact Scrum Master
            </a>
          </div>
        </div>
      ) : viewMode === 'board' ? (
        /* Vista Board (Kanban 4 colunas) */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
          {COLUMNS.map((col, colIndex) => {
            const colStories = visibleStories.filter((s) => s.status === col.id);

            return (
              <div
                key={col.id}
                className="bg-slate-100/80 border border-slate-200/70 rounded-xl p-3.5 min-h-[380px] space-y-3"
              >
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-bold text-slate-800">{col.label}</h2>
                  <span className="text-xs font-medium text-slate-500">{colStories.length}</span>
                </div>

                <div className="space-y-3">
                  {colStories.map((story) => (
                    <div
                      key={story.id}
                      className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-sm space-y-3"
                    >
                      <p className="text-sm font-bold text-slate-900 leading-snug">
                        {story.title}
                      </p>

                      <div className="flex items-center justify-between text-xs">
                        <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
                          {story.story_points}SP
                        </span>
                        <span className="text-slate-500">{story.assignee_label}</span>
                      </div>

                      {scope === 'unassigned' || !story.assigned_to_id ? (
                        <button
                          type="button"
                          onClick={() => handleTakeTask(story.id)}
                          className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
                        >
                          Take task
                        </button>
                      ) : (
                        <div className="flex items-center gap-2">
                          {colIndex > 0 && (
                            <button
                              type="button"
                              onClick={() => handleMoveStatus(story, 'prev')}
                              title="Move back"
                              className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-600"
                            >
                              <ArrowLeft size={14} />
                            </button>
                          )}
                          {colIndex < COLUMNS.length - 1 && (
                            <button
                              type="button"
                              onClick={() => handleMoveStatus(story, 'next')}
                              title="Move forward"
                              className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-600"
                            >
                              <ArrowRight size={14} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Vista List */
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
          {visibleStories.map((story) => (
            <div
              key={story.id}
              className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 hover:bg-slate-50"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900 truncate">{story.title}</p>
                <p className="text-xs text-slate-500">
                  {story.code} · {story.assignee_label}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-xs font-semibold">
                  {story.story_points}SP
                </span>

                {scope === 'unassigned' || !story.assigned_to_id ? (
                  <button
                    type="button"
                    onClick={() => handleTakeTask(story.id)}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                  >
                    Take task
                  </button>
                ) : (
                  <select
                    value={story.status}
                    onChange={async (e) => {
                      const res = await fetch(`${API_BASE_URL}/my-work/stories/${story.id}/`, {
                        method: 'PATCH',
                        headers: {
                          'Content-Type': 'application/json',
                          Authorization: `Bearer ${token}`,
                        },
                        body: JSON.stringify({ status: e.target.value }),
                      });
                      if (res.ok) await fetchWork();
                    }}
                    className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
                  >
                    {COLUMNS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}