import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';

// P23 - Administração: workspaces (UC-SM-09)
const API_URL = 'http://localhost:8000/api/';

const SPRINT_LENGTHS = [
  { value: 2, label: '2 weeks' },
  { value: 1, label: '1 week' },
  { value: 3, label: '3 weeks' },
];
const ESTIMATIONS = [
  { value: 'story_points', label: 'Story points' },
  { value: 'hours', label: 'Hours' },
];

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Vai para outra página da aplicação (o App ouve o hash do endereço)
const goTo = (page) => {
  window.location.hash = page;
};

const selectClass =
  'h-11 w-full rounded-lg border border-[#cfcfc8] bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2b4fd6]';

export default function AdminWorkspacesPage() {
  const { token, user } = useAuth();
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  const [spaces, setSpaces] = useState([]);
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [sprintLength, setSprintLength] = useState(2);
  const [estimation, setEstimation] = useState('story_points');
  const [members, setMembers] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [confirmId, setConfirmId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [spacesRes, peopleRes] = await Promise.all([
        fetch(`${API_URL}workspaces/`, { headers: authHeaders }),
        fetch(`${API_URL}users/mentions/`, { headers: authHeaders }),
      ]);
      if (!spacesRes.ok) throw new Error();
      setSpaces(await spacesRes.json());
      if (peopleRes.ok) setPeople(await peopleRes.json());
    } catch {
      setError('Could not load the workspaces.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const trimmed = name.trim();
  const duplicate =
    !!trimmed && spaces.some((w) => w.name.toLowerCase() === trimmed.toLowerCase());

  const toggleForm = () => {
    setFormOpen((open) => !open);
    setName('');
    setDescription('');
    setSprintLength(2);
    setEstimation('story_points');
    setMembers(user?.id ? { [user.id]: true } : {}); // quem cria já vem marcado
    setFormError('');
  };

  const toggleMember = (id) => setMembers((prev) => ({ ...prev, [id]: !prev[id] }));

  const create = async () => {
    if (!trimmed || duplicate || saving) return;
    setSaving(true);
    setFormError('');
    try {
      const res = await fetch(`${API_URL}workspaces/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          name: trimmed,
          description: description.trim(),
          sprint_length_weeks: Number(sprintLength),
          estimation,
          members: Object.keys(members).filter((id) => members[id]).map(Number),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(
          (Array.isArray(data.name) && data.name[0]) || 'The workspace could not be created.',
        );
      }
      setFormOpen(false);
      setOk(`Workspace “${trimmed}” created and members notified.`);
      await load();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const setArchived = async (space, archive) => {
    setError('');
    try {
      const res = await fetch(`${API_URL}workspaces/${space.id}/${archive ? 'archive' : 'restore'}/`, {
        method: 'POST',
        headers: authHeaders,
      });
      if (!res.ok) throw new Error();
      const updated = await res.json();
      setSpaces((prev) => {
        const next = prev.map((w) => (w.id === updated.id ? updated : w));
        // Ativos primeiro, arquivados no fim (a ordem que o servidor devolve)
        return [...next].sort((a, b) => Number(a.is_archived) - Number(b.is_archived) || a.id - b.id);
      });
      setOk(archive ? 'Workspace archived. History and metrics were kept.' : `“${space.name}” was restored.`);
    } catch {
      setError(`Could not ${archive ? 'archive' : 'restore'} “${space.name}”.`);
    } finally {
      setConfirmId(null);
    }
  };

  const askArchive = (space) => {
    if (space.is_archived) {
      setArchived(space, false);
    } else {
      setConfirmId(space.id);
      setOk('');
    }
  };

  const confirmSpace = spaces.find((w) => w.id === confirmId);

  return (
    <div className="relative space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">Workspaces</h1>
          <p className="text-sm text-slate-500">
            Separate spaces per team, with their own backlog and dashboards.
          </p>
        </div>
        <Button type="button" onClick={toggleForm} className="bg-[#2b4fd6] hover:bg-[#2343b8] text-white">
          <Plus className="w-4 h-4 mr-2" />
          Create workspace
        </Button>
      </div>

      {/* Separadores da administração */}
      <div role="tablist" className="flex flex-wrap gap-6 border-b border-slate-200">
        <button
          type="button"
          role="tab"
          aria-selected="false"
          onClick={() => goTo('admin')}
          className="pb-2.5 px-1 text-sm font-medium text-slate-500 hover:text-slate-800 border-b-2 border-transparent"
        >
          Users &amp; permissions
        </button>
        <button
          type="button"
          role="tab"
          aria-selected="true"
          className="pb-2.5 px-1 text-sm font-medium text-slate-900 border-b-2 border-[#2b4fd6]"
        >
          Workspaces
        </button>
        <span role="tab" aria-disabled="true" className="pb-2.5 px-1 text-sm font-medium text-slate-400">
          Audit log
        </span>
      </div>

      {ok && (
        <div role="status" className="flex items-center gap-2 rounded-lg bg-[#ddf1e4] px-4 py-3 text-sm text-[#175c32]">
          <CheckCircle2 size={16} /> {ok}
        </div>
      )}
      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg bg-[#fbe3e0] px-4 py-3 text-sm text-[#8a1f14]">
          <AlertCircle size={16} /> {error}
        </div>
      )}

      {/* Lista de workspaces */}
      {loading ? (
        <p className="text-sm text-slate-500">Loading workspaces...</p>
      ) : spaces.length === 0 && !error ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No workspaces yet. Create the first one.
        </div>
      ) : (
        <div className="grid gap-5 grid-cols-[repeat(auto-fit,minmax(260px,1fr))]">
          {spaces.map((w) => (
            <div
              key={w.id}
              data-testid={`workspace-${w.id}`}
              className={`flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-5 ${
                w.is_archived ? 'opacity-60' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="text-slate-900">{w.name}</strong>
                <span
                  className={`inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium ${
                    w.is_archived ? 'bg-[#efefea] text-[#4b4b45]' : 'bg-[#e8ecfb] text-[#1f3ba8]'
                  }`}
                >
                  {w.is_archived ? 'Archived' : 'Active'}
                </span>
              </div>
              <span className="text-[13px] text-slate-500">
                {plural(w.members_count, 'member')} · {plural(w.backlog_items, 'backlog item')}
              </span>
              <div className="flex gap-2 mt-1">
                <Button type="button" variant="outline" size="sm" className="bg-white" onClick={() => goTo('team')}>
                  Open
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="bg-white"
                  onClick={() => askArchive(w)}
                  aria-label={`${w.is_archived ? 'Restore' : 'Archive'} ${w.name}`}
                >
                  {w.is_archived ? 'Restore' : 'Archive'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Confirmação de arquivo */}
      {confirmSpace && (
        <div className="flex max-w-[520px] flex-col gap-2 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-slate-900">Archive “{confirmSpace.name}”?</h2>
          <p className="text-[13px] text-slate-500">
            The workspace is hidden from active lists. History and metrics are kept and can be viewed later.
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="bg-white" onClick={() => setConfirmId(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-[#2b4fd6] hover:bg-[#2343b8] text-white"
              onClick={() => setArchived(confirmSpace, true)}
            >
              Archive
            </Button>
          </div>
        </div>
      )}

      {/* Formulário de novo workspace */}
      {formOpen && (
        <div className="grid items-start gap-5 grid-cols-[repeat(auto-fit,minmax(340px,1fr))]">
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-[17px] font-semibold text-slate-900">New workspace</h2>

            <div className="space-y-1.5">
              <Label htmlFor="ws-name" className="text-xs font-medium text-slate-600">
                Name *
              </Label>
              <Input
                id="ws-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={duplicate}
                className={`h-11 bg-white ${duplicate ? 'border-[#b3261e] ring-2 ring-[#fbe3e0]' : ''}`}
              />
            </div>
            {duplicate && (
              <div role="alert" className="rounded-lg bg-[#fbe3e0] px-4 py-3 text-[13px] text-[#8a1f14]">
                <b>A workspace with this name already exists.</b> Please choose a unique name.
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="ws-desc" className="text-xs font-medium text-slate-600">
                Description
              </Label>
              <Textarea
                id="ws-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={255}
                className="min-h-[84px] bg-white"
              />
            </div>

            <div className="flex gap-3">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="ws-sprint" className="text-xs font-medium text-slate-600">
                  Sprint length
                </Label>
                <select
                  id="ws-sprint"
                  className={selectClass}
                  value={sprintLength}
                  onChange={(e) => setSprintLength(e.target.value)}
                >
                  {SPRINT_LENGTHS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="ws-est" className="text-xs font-medium text-slate-600">
                  Estimation
                </Label>
                <select
                  id="ws-est"
                  className={selectClass}
                  value={estimation}
                  onChange={(e) => setEstimation(e.target.value)}
                >
                  {ESTIMATIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-slate-600">Members</span>
              <div className="flex flex-wrap gap-2">
                {people.map((p) => {
                  const on = !!members[p.id];
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleMember(p.id)}
                      className={`h-8 rounded-full px-3 text-xs font-medium ${
                        on ? 'bg-[#e8ecfb] text-[#1f3ba8]' : 'bg-[#efefea] text-[#4b4b45]'
                      }`}
                    >
                      {on ? '✓' : '+'} {p.full_name}
                    </button>
                  );
                })}
              </div>
            </div>

            {formError && (
              <div role="alert" className="rounded-lg bg-[#fbe3e0] px-4 py-3 text-[13px] text-[#8a1f14]">
                {formError}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" className="bg-white" onClick={toggleForm}>
                Cancel
              </Button>
              <Button
                type="button"
                onClick={create}
                disabled={!trimmed || duplicate || saving}
                className="bg-[#2b4fd6] hover:bg-[#2343b8] text-white"
              >
                Save and create
              </Button>
            </div>
          </div>

          <div className="flex gap-2.5 rounded-lg bg-[#e8ecfb] px-4 py-3 text-[13px] text-[#1f3ba8]">
            <Info size={16} className="mt-0.5 shrink-0" />
            <div>
              <b>Data isolation</b>
              <br />
              Members only see their own workspace’s boards and dashboards, unless they have explicit permission.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
