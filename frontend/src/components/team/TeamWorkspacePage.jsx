import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AtSign, Check, Mail, Plus, RefreshCw, Send, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';

const API_BASE_URL = 'http://localhost:8000/api';
const API_TEAMS_URL = `${API_BASE_URL}/teams/`;
const API_MY_INVITATIONS_URL = `${API_BASE_URL}/team-invitations/`;
const REFRESH_INTERVAL_MS = 15000; // atualização automática a cada 15 segundos

const CONFIRM_TEXT = {
  leave: 'Leave this team?',
  remove: 'Remove from team?',
  transfer: 'Make owner?',
};

const getInitials = (name = '') =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => (part[0] ? part[0].toUpperCase() : ''))
    .join('') || 'U';

const formatTime = (iso) =>
  new Date(iso).toLocaleString('pt-PT', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

// Para usar nomes de pessoas dentro de uma expressão regular sem partir nada
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toList = (data) => (Array.isArray(data) ? data : data?.results || []);

export default function TeamWorkspacePage() {
  const { token, user } = useAuth();
  // Criar equipas depende da função da conta
  const canCreate = Boolean(user?.is_admin || user?.role === 'scrum_master');

  const [teams, setTeams] = useState([]);
  const [selectedTeamId, setSelectedTeamId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [myInvitations, setMyInvitations] = useState([]);
  const [teamInvitations, setTeamInvitations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [showMentions, setShowMentions] = useState(false);
  const [sending, setSending] = useState(false);
  // Confirmação pendente: { memberId, type: 'leave' | 'remove' | 'transfer' }
  const [confirm, setConfirm] = useState(null);

  // ---- Valores calculados a partir da equipa escolhida ----
  const selectedTeam = teams.find((team) => team.id === selectedTeamId) || null;
  const members = useMemo(() => selectedTeam?.members || [], [selectedTeam]);
  const isMember = members.some((m) => m.id === user?.id);
  const isOwner = Boolean(selectedTeam && selectedTeam.owner === user?.id);
  // Gerir a equipa: admin, ou membro que seja Scrum Master ou dono
  const canManageTeam = Boolean(
    user?.is_admin || (isMember && (user?.role === 'scrum_master' || isOwner))
  );
  const canTransfer = Boolean(user?.is_admin || isOwner);

  // Nível de cada pessoa na equipa: admin > dono > scrum master > restantes
  const rankOf = (person) => {
    if (person.is_admin) return 3;
    if (selectedTeam?.owner === person.id) return 2;
    if (person.role === 'scrum_master') return 1;
    return 0;
  };
  const myRank = user?.is_admin ? 3 : isOwner ? 2 : user?.role === 'scrum_master' ? 1 : 0;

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
      if (!response.ok) {
        const firstValue = data && typeof data === 'object' ? Object.values(data)[0] : null;
        const message =
          data?.detail ||
          (Array.isArray(firstValue) ? firstValue[0] : null) ||
          'Ocorreu um erro. Tenta novamente.';
        throw new Error(message);
      }
      return data;
    },
    [token]
  );

  // silent = atualização em segundo plano: não mostra "A carregar" nem erros
  const loadTeams = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      try {
        const list = toList(await apiFetch(API_TEAMS_URL));
        setTeams(list);
        // Mantém a equipa escolhida se ainda existir; senão escolhe a primeira
        setSelectedTeamId((current) =>
          list.some((team) => team.id === current) ? current : list[0]?.id ?? null
        );
      } catch (err) {
        if (!silent) setError(err.message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [apiFetch]
  );

  const loadMyInvitations = useCallback(async () => {
    try {
      setMyInvitations(toList(await apiFetch(API_MY_INVITATIONS_URL)));
    } catch {
      // Se falhar, a página continua a funcionar sem a caixa de convites
    }
  }, [apiFetch]);

  const loadMessages = useCallback(
    async (teamId) => {
      try {
        setMessages(toList(await apiFetch(`${API_TEAMS_URL}${teamId}/messages/`)));
      } catch (err) {
        setError(err.message);
      }
    },
    [apiFetch]
  );

  const loadTeamInvitations = useCallback(
    async (teamId) => {
      try {
        setTeamInvitations(toList(await apiFetch(`${API_TEAMS_URL}${teamId}/invitations/`)));
      } catch {
        setTeamInvitations([]);
      }
    },
    [apiFetch]
  );

  const refreshAll = useCallback(() => {
    loadTeams({ silent: true });
    loadMyInvitations();
    if (selectedTeamId) {
      loadMessages(selectedTeamId);
      if (canManageTeam) loadTeamInvitations(selectedTeamId);
    }
  }, [selectedTeamId, canManageTeam, loadTeams, loadMyInvitations, loadMessages, loadTeamInvitations]);

  // Primeiro carregamento
  useEffect(() => {
    if (!token) return;
    loadTeams();
    loadMyInvitations();
  }, [token, loadTeams, loadMyInvitations]);

  // Sempre que muda a equipa escolhida
  useEffect(() => {
    setConfirm(null);
    if (!selectedTeamId) {
      setMessages([]);
      return;
    }
    loadMessages(selectedTeamId);
  }, [selectedTeamId, loadMessages]);

  // Convites pendentes da equipa: só para quem a gere
  useEffect(() => {
    if (selectedTeamId && canManageTeam) loadTeamInvitations(selectedTeamId);
    else setTeamInvitations([]);
  }, [selectedTeamId, canManageTeam, loadTeamInvitations]);

  // Atualização automática (não corre com o separador do browser escondido)
  useEffect(() => {
    if (!token) return undefined;
    const timer = setInterval(() => {
      if (!document.hidden) refreshAll();
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [token, refreshAll]);

  // A mensagem de sucesso desaparece sozinha
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(''), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  const mentionRegex = useMemo(() => {
    const names = members.map((m) => escapeRegExp(m.full_name)).filter(Boolean);
    return names.length ? new RegExp(`(@(?:${names.join('|')}))`, 'g') : null;
  }, [members]);

  // Destaca a azul as menções (@Nome) dentro de uma mensagem
  const renderContent = (content) => {
    if (!mentionRegex) return content;
    return content.split(mentionRegex).map((part, index) =>
      index % 2 === 1 ? (
        <span key={index} className="font-medium text-blue-700">
          {part}
        </span>
      ) : (
        part
      )
    );
  };

  const replaceTeam = (updated) =>
    setTeams((prev) => prev.map((team) => (team.id === updated.id ? updated : team)));

  const handleCreateTeam = async (e) => {
    e.preventDefault();
    const name = newTeamName.trim();
    if (!name) return;
    setError('');
    try {
      const created = await apiFetch(API_TEAMS_URL, {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      setTeams((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedTeamId(created.id);
      setNewTeamName('');
      setShowCreate(false);
      setNotice(`Team "${created.name}" created.`);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleInvite = async (e) => {
    e.preventDefault();
    const email = inviteEmail.trim();
    if (!email || !selectedTeam || inviting) return;
    setInviting(true);
    setError('');
    try {
      const created = await apiFetch(`${API_TEAMS_URL}${selectedTeam.id}/invitations/`, {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setTeamInvitations((prev) => [created, ...prev]);
      setInviteEmail('');
      setNotice(`Invitation sent to ${created.invited_user_name}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setInviting(false);
    }
  };

  const handleCancelInvitation = async (invitation) => {
    if (!selectedTeam) return;
    setError('');
    try {
      await apiFetch(`${API_TEAMS_URL}${selectedTeam.id}/invitations/${invitation.id}/`, {
        method: 'DELETE',
      });
      setTeamInvitations((prev) => prev.filter((inv) => inv.id !== invitation.id));
      setNotice(`Invitation to ${invitation.invited_user_name} cancelled.`);
    } catch (err) {
      setError(err.message);
    }
  };

  // Aceitar ou recusar um convite recebido
  const handleRespond = async (invitation, action) => {
    setError('');
    try {
      await apiFetch(`${API_MY_INVITATIONS_URL}${invitation.id}/${action}/`, { method: 'POST' });
      setMyInvitations((prev) => prev.filter((inv) => inv.id !== invitation.id));
      if (action === 'accept') {
        await loadTeams({ silent: true });
        setSelectedTeamId(invitation.team);
        setNotice(`You joined ${invitation.team_name}.`);
      } else {
        setNotice('Invitation declined.');
      }
    } catch (err) {
      setError(err.message);
    }
  };

  // Só corre depois de a pessoa confirmar ("Yes")
  const handleRemove = async (member) => {
    if (!selectedTeam) return;
    const isSelf = member.id === user?.id;
    setError('');
    try {
      const updated = await apiFetch(`${API_TEAMS_URL}${selectedTeam.id}/members/${member.id}/`, {
        method: 'DELETE',
      });
      setConfirm(null);
      replaceTeam(updated);
      if (isSelf) {
        // Quem sai deixa de ver a equipa
        await loadTeams({ silent: true });
        setNotice(`You left ${selectedTeam.name}.`);
      } else {
        setNotice(`${member.full_name} removed from the team.`);
      }
    } catch (err) {
      setConfirm(null);
      setError(err.message);
    }
  };

  const handleTransfer = async (member) => {
    if (!selectedTeam) return;
    setError('');
    try {
      const updated = await apiFetch(`${API_TEAMS_URL}${selectedTeam.id}/transfer-ownership/`, {
        method: 'POST',
        body: JSON.stringify({ user_id: member.id }),
      });
      setConfirm(null);
      replaceTeam(updated);
      setNotice(`${member.full_name} is now the owner.`);
    } catch (err) {
      setConfirm(null);
      setError(err.message);
    }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    const content = messageText.trim();
    if (!content || !selectedTeam || sending) return;
    setSending(true);
    setError('');
    try {
      const created = await apiFetch(`${API_TEAMS_URL}${selectedTeam.id}/messages/`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      setMessages((prev) => [...prev, created]);
      setMessageText('');
      setShowMentions(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  const handleMessageChange = (e) => {
    const value = e.target.value;
    setMessageText(value);
    // Escrever "@" abre a lista de membros para mencionar
    if (value.endsWith('@')) setShowMentions(true);
  };

  const handleMessageKeyDown = (e) => {
    // Enter envia; Shift+Enter muda de linha
    if (e.key === 'Enter' && !e.shiftKey) handleSend(e);
  };

  const insertMention = (member) => {
    setMessageText((prev) => {
      const base = prev.endsWith('@') ? prev.slice(0, -1) : prev;
      const spacer = base && !base.endsWith(' ') ? ' ' : '';
      return `${base}${spacer}@${member.full_name} `;
    });
    setShowMentions(false);
  };

  if (loading) {
    return <div className="text-sm text-slate-500">A carregar equipas...</div>;
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Team workspace</h1>
          <p className="text-sm text-slate-500 mt-1">
            {selectedTeam ? selectedTeam.name : 'Talk with your team and see who is working on what.'}
          </p>
        </div>
        <div className="flex items-end gap-3">
          {teams.length > 1 && (
            <div className="flex flex-col gap-1">
              <label htmlFor="team-select" className="text-xs font-medium text-slate-600">
                Team
              </label>
              <select
                id="team-select"
                value={selectedTeamId ?? ''}
                onChange={(e) => setSelectedTeamId(Number(e.target.value))}
                className="h-10 rounded-md border border-slate-200 bg-white px-3 text-sm"
              >
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {canCreate && (
            <Button
              type="button"
              onClick={() => setShowCreate((open) => !open)}
              className="bg-blue-600 hover:bg-blue-700 text-white"
            >
              <Plus /> New team
            </Button>
          )}
        </div>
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

      {/* Convites recebidos */}
      {myInvitations.length > 0 && (
        <section className="bg-blue-50 border border-blue-200 rounded-xl p-4 space-y-3">
          <h2 className="text-sm font-semibold text-blue-900 flex items-center gap-2">
            <Mail size={16} /> Team invitations
          </h2>
          {myInvitations.map((invitation) => (
            <div
              key={invitation.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-lg border border-blue-100 p-3"
            >
              <p className="text-sm text-slate-700">
                <strong>{invitation.invited_by_name || 'Someone'}</strong> invited you to join{' '}
                <strong>{invitation.team_name}</strong>.
              </p>
              <div className="flex gap-2 shrink-0">
                <Button type="button" variant="outline" onClick={() => handleRespond(invitation, 'decline')}>
                  Decline
                </Button>
                <Button
                  type="button"
                  onClick={() => handleRespond(invitation, 'accept')}
                  className="bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <Check /> Accept
                </Button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Criar equipa (Scrum Master / admin) */}
      {canCreate && showCreate && (
        <form
          onSubmit={handleCreateTeam}
          className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex flex-col sm:flex-row gap-3 sm:items-end"
        >
          <div className="flex-1 space-y-1.5">
            <label htmlFor="new-team-name" className="text-xs font-medium text-slate-600">
              Team name
            </label>
            <Input
              id="new-team-name"
              value={newTeamName}
              onChange={(e) => setNewTeamName(e.target.value)}
              placeholder="e.g. Team A — Web"
              maxLength={80}
              className="bg-white"
            />
          </div>
          <Button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white">
            Create team
          </Button>
        </form>
      )}

      {!selectedTeam ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-10 text-center">
          <p className="font-semibold text-slate-900">No team yet</p>
          <p className="text-sm text-slate-500 mt-1">
            {canCreate
              ? 'Create the first team with "New team".'
              : myInvitations.length > 0
              ? 'Accept an invitation above to join a team.'
              : 'You are not a member of any team yet. Ask your Scrum Master to invite you.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Discussão */}
          <section className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Discussion</h2>
              <Button type="button" variant="ghost" onClick={refreshAll} className="text-slate-500">
                <RefreshCw /> Refresh
              </Button>
            </div>

            <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100">
              {messages.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  No messages yet. Start the conversation.
                </p>
              ) : (
                messages.map((message) => (
                  <div key={message.id} className="py-3 flex items-start gap-3">
                    <div className="w-8 h-8 rounded-full bg-blue-600 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                      {getInitials(message.author_name)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm">
                        <span className="font-semibold text-slate-900">{message.author_name}</span>
                        <span className="text-slate-400"> · {formatTime(message.created_at)}</span>
                      </div>
                      <p className="text-sm text-slate-700 whitespace-pre-line break-words">
                        {renderContent(message.content)}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>

            {isMember ? (
              <form onSubmit={handleSend} className="space-y-2 border-t border-slate-200 pt-4">
                <Textarea
                  value={messageText}
                  onChange={handleMessageChange}
                  onKeyDown={handleMessageKeyDown}
                  placeholder="Write a message… (type @ to mention a member)"
                  rows={3}
                  className="bg-white"
                />
                {showMentions && (
                  <div className="flex flex-wrap gap-2">
                    {members.map((member) => (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => insertMention(member)}
                        className="px-2.5 py-1 rounded-full border border-slate-200 text-xs text-slate-700 hover:border-blue-300 hover:text-blue-700"
                      >
                        @{member.full_name}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setShowMentions((open) => !open)}
                    className="text-slate-500"
                  >
                    <AtSign /> Mention
                  </Button>
                  <Button
                    type="submit"
                    disabled={sending || !messageText.trim()}
                    className="bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    <Send /> Send
                  </Button>
                </div>
              </form>
            ) : (
              <p className="text-sm text-slate-500 border-t border-slate-200 pt-4">
                Only team members can post messages.
              </p>
            )}
          </section>

          {/* Membros */}
          <section className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Members</h2>
              <span className="text-xs text-slate-500">{members.length} members</span>
            </div>

            <ul className="divide-y divide-slate-100">
              {members.map((member) => {
                const isSelf = member.id === user?.id;
                const memberIsOwner = selectedTeam.owner === member.id;
                return (
                  <li key={member.id} className="py-2.5 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-slate-200 text-slate-700 text-xs font-semibold flex items-center justify-center shrink-0">
                      {getInitials(member.full_name)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {member.full_name}
                        {isSelf && <span className="text-slate-400 font-normal"> (you)</span>}
                        {memberIsOwner && (
                          <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">
                            Owner
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500">{member.role_label}</p>
                    </div>

                    {confirm?.memberId === member.id ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-xs text-slate-600">{CONFIRM_TEXT[confirm.type]}</span>
                        <button
                          type="button"
                          onClick={() =>
                            confirm.type === 'transfer' ? handleTransfer(member) : handleRemove(member)
                          }
                          className={`px-2 py-1 rounded text-xs font-medium text-white ${
                            confirm.type === 'transfer'
                              ? 'bg-blue-600 hover:bg-blue-700'
                              : 'bg-red-600 hover:bg-red-700'
                          }`}
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirm(null)}
                          className="px-2 py-1 rounded text-xs font-medium text-slate-600 hover:bg-slate-100"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 shrink-0">
                        {isSelf && (
                          <button
                            type="button"
                            onClick={() => setConfirm({ memberId: member.id, type: 'leave' })}
                            aria-label="Leave team"
                            className="px-1.5 py-1 rounded text-xs font-medium text-slate-400 hover:text-red-600 hover:bg-red-50"
                          >
                            Leave
                          </button>
                        )}
                        {!isSelf && canTransfer && !memberIsOwner && (
                          <button
                            type="button"
                            onClick={() => setConfirm({ memberId: member.id, type: 'transfer' })}
                            aria-label={`Make ${member.full_name} owner`}
                            className="px-1.5 py-1 rounded text-xs font-medium text-slate-400 hover:text-blue-700 hover:bg-blue-50"
                          >
                            Make owner
                          </button>
                        )}
                        {!isSelf && canManageTeam && rankOf(member) < myRank && (
                          <button
                            type="button"
                            onClick={() => setConfirm({ memberId: member.id, type: 'remove' })}
                            aria-label={`Remove ${member.full_name}`}
                            className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                          >
                            <X size={16} />
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {canManageTeam && (
              <form onSubmit={handleInvite} className="pt-3 border-t border-slate-200 space-y-2">
                <label htmlFor="invite-email" className="text-xs font-medium text-slate-600">
                  Invite by email
                </label>
                <div className="flex gap-2">
                  <Input
                    id="invite-email"
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="bg-white flex-1 min-w-0"
                  />
                  <Button
                    type="submit"
                    disabled={inviting || !inviteEmail.trim()}
                    className="bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    <Mail /> Send invite
                  </Button>
                </div>
                <p className="text-xs text-slate-500">
                  The person must already have a Roadly account. They will need to accept the invitation.
                </p>
              </form>
            )}

            {canManageTeam && teamInvitations.length > 0 && (
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <h3 className="text-xs font-medium text-slate-600">Pending invitations</h3>
                <ul className="space-y-2">
                  {teamInvitations.map((invitation) => (
                    <li key={invitation.id} className="flex items-center justify-between gap-2 text-sm">
                      <div className="min-w-0">
                        <p className="text-slate-800 truncate">{invitation.invited_user_name}</p>
                        <p className="text-xs text-slate-500 truncate">{invitation.invited_user_email}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCancelInvitation(invitation)}
                        className="text-xs font-medium text-slate-500 hover:text-red-600 shrink-0"
                      >
                        Cancel
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}