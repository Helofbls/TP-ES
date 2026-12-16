import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { FileText, ExternalLink, CornerUpLeft, X, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import VersionList from './VersionList';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Textarea } from './ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';

const API_REQUESTS_URL = 'http://localhost:8000/api/requests/';
const API_MENTIONS_URL = 'http://localhost:8000/api/users/mentions/';
const API_TEAM_CHOICES_URL = 'http://localhost:8000/api/teams/choices/';

const STATUS_STYLES = {
  new: 'bg-slate-100 text-slate-700 border-slate-200',
  under_review: 'bg-amber-100/80 text-amber-800 border-amber-200',
  approved: 'bg-blue-100/80 text-blue-800 border-blue-200',
  rejected: 'bg-red-100/80 text-red-800 border-red-200',
  planned: 'bg-purple-100/80 text-purple-800 border-purple-200',
  in_progress: 'bg-indigo-100/80 text-indigo-800 border-indigo-200',
  completed: 'bg-emerald-100/80 text-emerald-800 border-emerald-200',
};

const TAG_COLORS = [
  'text-blue-600',
  'text-purple-600',
  'text-emerald-600',
  'text-pink-600',
  'text-indigo-600',
  'text-amber-600',
];

const AVATAR_COLORS = [
  'bg-slate-600',
  'bg-blue-600',
  'bg-amber-700',
  'bg-emerald-600',
  'bg-purple-600',
];

const API_STORIES_URL = 'http://localhost:8000/api/user-stories/';
const STORY_STATUSES = ['approved', 'planned', 'in_progress', 'completed'];

export default function FeatureRequestDetail({ requestId, onBack, onEdit, onOpenStory = () => {} }) {
  const { token, user } = useAuth();
  const isTeam = Boolean(user?.is_admin || ['developer', 'product_owner', 'scrum_master'].includes(user?.role));
  const canGenerate = Boolean(user?.is_admin || ['product_owner', 'scrum_master'].includes(user?.role));
  const [versions, setVersions] = useState([]);
  const [stories, setStories] = useState([]);
  const [generating, setGenerating] = useState(false);
  const [storyError, setStoryError] = useState('');
  const commentInputRef = useRef(null);
  const replyInputRef = useRef(null);

  const [requestData, setRequestData] = useState(null);
  const [comments, setComments] = useState([]);
  const [activities, setActivities] = useState([]);
  const [mentionUsers, setMentionUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [activeTab, setActiveTab] = useState('comments');
  const [newComment, setNewComment] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [voting, setVoting] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [teamOptions, setTeamOptions] = useState([]);

  // Estado para subcomentários (resposta inline debaixo do comentário)
  const [replyingTo, setReplyingTo] = useState(null); // { commentId, authorName }
  const [replyText, setReplyText] = useState('');
  const [postingReply, setPostingReply] = useState(false);

  // Estado para autocomplete de @menções ('main' | 'reply')
  const [mentionContext, setMentionContext] = useState(null); // { target, start, end, query }
  const [selectedMentionIndex, setSelectedMentionIndex] = useState(0);

  const loadAllData = useCallback(async () => {
    if (!token || !requestId) return;
    setLoading(true);
    setError('');

    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [reqRes, commentsRes, activityRes, mentionsRes] = await Promise.all([
        fetch(`${API_REQUESTS_URL}${requestId}/`, { headers }),
        fetch(`${API_REQUESTS_URL}${requestId}/comments/`, { headers }),
        fetch(`${API_REQUESTS_URL}${requestId}/activity/`, { headers }),
        fetch(API_MENTIONS_URL, { headers }),
      ]);

      if (!reqRes.ok) {
        throw new Error('Não foi possível carregar o pedido.');
      }

      const [reqJson, commentsJson, activityJson, mentionsJson] = await Promise.all([
        reqRes.json(),
        commentsRes.ok ? commentsRes.json() : [],
        activityRes.ok ? activityRes.json() : [],
        mentionsRes.ok ? mentionsRes.json() : [],
      ]);

      setRequestData(reqJson);
      setComments(Array.isArray(commentsJson) ? commentsJson : []);
      setActivities(Array.isArray(activityJson) ? activityJson : []);
      setMentionUsers(Array.isArray(mentionsJson) ? mentionsJson : []);
    } catch (err) {
      setError(err.message || 'Erro de ligação ao servidor.');
    } finally {
      setLoading(false);
    }
  }, [token, requestId]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  // Versões do pedido
  useEffect(() => {
    if (!token || !requestId) return;
    fetch(`${API_REQUESTS_URL}${requestId}/versions/`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => setVersions(Array.isArray(data) ? data : []))
      .catch(() => setVersions([]));
  }, [token, requestId]);

  // User stories ligadas a este pedido (só a equipa as pode ver)
  useEffect(() => {
    if (!token || !requestId || !isTeam) return;
    fetch(`${API_STORIES_URL}?request=${requestId}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => setStories(Array.isArray(data) ? data : data?.results || []))
      .catch(() => setStories([]));
  }, [token, requestId, isTeam]);

  const generateStories = async () => {
    setGenerating(true);
    setStoryError('');
    try {
      const res = await fetch(`${API_STORIES_URL}suggest/`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ request: requestId }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail || 'Não foi possível gerar as user stories.');
      setStories((prev) => [...prev, ...data]);
    } catch (err) {
      setStoryError(err.message);
    } finally {
      setGenerating(false);
    }
  };

  // Equipas para o campo "Assigned team" (só a equipa interna as pode escolher)
  const canChangeStatus = Boolean(requestData?.can_change_status);
  useEffect(() => {
    if (!token || !canChangeStatus) return;
    fetch(API_TEAM_CHOICES_URL, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => setTeamOptions(Array.isArray(data) ? data : []))
      .catch(() => setTeamOptions([]));
  }, [token, canChangeStatus]);

  const totalCommentsCount = useMemo(() => {
    return comments.reduce((acc, c) => acc + 1 + (c.replies ? c.replies.length : 0), 0);
  }, [comments]);

  const filteredMentionUsers = useMemo(() => {
    if (!mentionContext) return [];
    const q = mentionContext.query.toLowerCase();
    return mentionUsers
      .filter(
        (u) =>
          u.full_name.toLowerCase().includes(q) ||
          (u.role_label || '').toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [mentionContext, mentionUsers]);

  const detectMention = (value, cursor, target) => {
    const textBeforeCursor = value.slice(0, cursor);
    const match = textBeforeCursor.match(/(?:^|\s)@([^\s@]*)$/);

    if (match) {
      const query = match[1];
      const start = cursor - query.length - 1;
      setMentionContext({ target, start, end: cursor, query });
      setSelectedMentionIndex(0);
    } else if (mentionContext?.target === target) {
      setMentionContext(null);
    }
  };

  const handleMainCommentChange = (e) => {
    const value = e.target.value;
    const cursor = e.target.selectionStart ?? value.length;
    setNewComment(value);
    detectMention(value, cursor, 'main');
  };

  const handleReplyTextChange = (e) => {
    const value = e.target.value;
    const cursor = e.target.selectionStart ?? value.length;
    setReplyText(value);
    detectMention(value, cursor, 'reply');
  };

  const insertMention = (userObj) => {
    if (!mentionContext) return;
    const isReply = mentionContext.target === 'reply';
    const currentText = isReply ? replyText : newComment;
    const setText = isReply ? setReplyText : setNewComment;
    const inputRef = isReply ? replyInputRef : commentInputRef;

    const before = currentText.slice(0, mentionContext.start);
    const after = currentText.slice(mentionContext.end);
    const inserted = `@${userObj.full_name} `;
    const updatedText = `${before}${inserted}${after}`;

    setText(updatedText);
    setMentionContext(null);

    requestAnimationFrame(() => {
      if (inputRef.current) {
        const nextCursor = before.length + inserted.length;
        inputRef.current.focus();
        inputRef.current.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const handleTextKeyDown = (e, target) => {
    if (!mentionContext || mentionContext.target !== target || filteredMentionUsers.length === 0) {
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedMentionIndex((prev) => (prev + 1) % filteredMentionUsers.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedMentionIndex((prev) =>
        prev === 0 ? filteredMentionUsers.length - 1 : prev - 1
      );
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      insertMention(filteredMentionUsers[selectedMentionIndex]);
    } else if (e.key === 'Escape') {
      setMentionContext(null);
    }
  };

  const openInlineReply = (parentCommentId, targetAuthorName) => {
    setReplyingTo({ commentId: parentCommentId, authorName: targetAuthorName });
    setReplyText(targetAuthorName ? `@${targetAuthorName} ` : '');
    setMentionContext(null);
    requestAnimationFrame(() => {
      if (replyInputRef.current) {
        replyInputRef.current.focus();
        const len = replyInputRef.current.value.length;
        replyInputRef.current.setSelectionRange(len, len);
      }
    });
  };

  const renderCommentContent = (text) => {
    if (!text) return null;

    const escapedNames = [...mentionUsers]
      .sort((a, b) => b.full_name.length - a.full_name.length)
      .map((u) => u.full_name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

    const pattern =
      escapedNames.length > 0
        ? new RegExp(`(@(?:${escapedNames.join('|')}|[\\wÀ-ÿ-]+))`, 'g')
        : /(@[\wÀ-ÿ-]+)/g;

    return text.split(pattern).map((part, index) => {
      if (part.startsWith('@') && part.length > 1) {
        return (
          <span
            key={index}
            className="inline-block bg-blue-50 text-blue-700 font-medium px-1.5 rounded"
          >
            {part}
          </span>
        );
      }
      return <React.Fragment key={index}>{part}</React.Fragment>;
    });
  };

  const handleToggleVote = async () => {
    if (voting || !requestData) return;
    setVoting(true);
    try {
      const res = await fetch(`${API_REQUESTS_URL}${requestId}/vote/`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const result = await res.json();
        setRequestData((prev) => ({
          ...prev,
          has_voted: result.voted,
          votes_count: result.votes_count,
        }));
      }
    } finally {
      setVoting(false);
    }
  };

  const handleStatusChange = async (newStatus) => {
    if (updatingStatus || !requestData || newStatus === requestData.status) return;
    setUpdatingStatus(true);
    try {
      const res = await fetch(`${API_REQUESTS_URL}${requestId}/`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status: newStatus }),
      });

      if (res.ok) {
        const updated = await res.json();
        setRequestData(updated);
        const activityRes = await fetch(`${API_REQUESTS_URL}${requestId}/activity/`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (activityRes.ok) {
          setActivities(await activityRes.json());
        }
      }
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleTeamChange = async (value) => {
    const teamId = value === 'unassigned' ? null : Number(value);
    if (updatingStatus || !requestData || teamId === (requestData.assigned_team ?? null)) return;
    setUpdatingStatus(true);
    try {
      const res = await fetch(`${API_REQUESTS_URL}${requestId}/`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ assigned_team: teamId }),
      });
      if (res.ok) {
        setRequestData(await res.json());
        const activityRes = await fetch(`${API_REQUESTS_URL}${requestId}/activity/`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (activityRes.ok) setActivities(await activityRes.json());
      }
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleAddComment = async () => {
    const trimmed = newComment.trim();
    if (!trimmed || postingComment) return;

    setPostingComment(true);
    try {
      const res = await fetch(`${API_REQUESTS_URL}${requestId}/comments/`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content: trimmed }),
      });

      if (res.ok) {
        const created = await res.json();
        setComments((prev) => [...prev, { ...created, replies: created.replies || [] }]);
        setNewComment('');
        setMentionContext(null);
      }
    } finally {
      setPostingComment(false);
    }
  };

  const handleAddReply = async (parentCommentId) => {
    const trimmed = replyText.trim();
    if (!trimmed || postingReply) return;

    setPostingReply(true);
    try {
      const res = await fetch(`${API_REQUESTS_URL}${requestId}/comments/`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content: trimmed, parent: parentCommentId }),
      });

      if (res.ok) {
        const createdReply = await res.json();
        setComments((prev) =>
          prev.map((c) =>
            c.id === parentCommentId
              ? { ...c, replies: [...(c.replies || []), createdReply] }
              : c
          )
        );
        setReplyText('');
        setReplyingTo(null);
        setMentionContext(null);
      }
    } finally {
      setPostingReply(false);
    }
  };

  const handleDeleteComment = async (commentId, parentId = null) => {
    try {
      const res = await fetch(`${API_REQUESTS_URL}${requestId}/comments/${commentId}/`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (res.ok) {
        if (parentId === null) {
          setComments((prev) => prev.filter((c) => c.id !== commentId));
        } else {
          setComments((prev) =>
            prev.map((c) =>
              c.id === parentId
                ? { ...c, replies: (c.replies || []).filter((r) => r.id !== commentId) }
                : c
            )
          );
        }
      }
    } catch (err) {
      console.error('Erro ao apagar comentário:', err);
    }
  };

  const getInitials = (name) => {
    if (!name) return '?';
    return name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('');
  };

  const formatShortDate = (isoString) => {
    if (!isoString) return '';
    return new Date(isoString).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
    });
  };

  const formatRelativeTime = (isoString) => {
    if (!isoString) return '';
    const diffSeconds = Math.floor((Date.now() - new Date(isoString).getTime()) / 1000);
    if (diffSeconds < 60) return 'just now';
    const diffMinutes = Math.floor(diffSeconds / 60);
    if (diffMinutes < 60) return `${diffMinutes} min ago`;
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours} h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays} d ago`;
    return formatShortDate(isoString);
  };

  const isImageAttachment = (url) => {
    if (!url) return false;
    return /\.(png|jpe?g|gif|webp|svg)$/i.test(url.split('?')[0]);
  };

  const renderMentionDropdown = (target) => {
    if (!mentionContext || mentionContext.target !== target || filteredMentionUsers.length === 0) {
      return null;
    }

    return (
      <div className="mb-1.5 z-30 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden max-w-sm">
        {filteredMentionUsers.map((u, idx) => (
          <button
            key={u.id}
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              insertMention(u);
            }}
            className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-3 text-xs transition-colors ${
              idx === selectedMentionIndex
                ? 'bg-blue-50 text-blue-700'
                : 'hover:bg-slate-50 text-slate-800'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-[10px] font-semibold flex items-center justify-center shrink-0">
                {getInitials(u.full_name)}
              </span>
              <span className="font-medium truncate">{u.full_name}</span>
            </div>
            <span className="text-[11px] text-slate-400 shrink-0">{u.role_label}</span>
          </button>
        ))}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-sm text-slate-500">
        A carregar pedido...
      </div>
    );
  }

  if (error || !requestData) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="text-sm text-slate-500 hover:text-slate-700"
        >
          ← Feature requests
        </button>
        <div className="bg-white rounded-xl border border-red-200 p-8 text-center text-sm text-red-600">
          {error || 'Pedido não encontrado.'}
        </div>
      </div>
    );
  }

  const tagsList = (requestData.tags || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  return (
    <div className="space-y-6">
      {/* CABEÇALHO */}
      <div className="relative flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={onBack}
            className="absolute -top-6 left-0 text-sm text-slate-500 hover:text-slate-700 flex items-center gap-1"
          >
            ← Feature requests
          </button>

          <h1 className="!mt-0 text-[26px] font-semibold leading-8 text-[#17181c]">{requestData.title}</h1>

          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className={`text-xs font-medium px-3 py-0.5 rounded-full border shadow-none ${
                STATUS_STYLES[requestData.status] || STATUS_STYLES.new
              }`}
            >
              {requestData.status_label || requestData.status}
            </Badge>

            <Badge
              variant="outline"
              className="text-xs font-medium px-3 py-0.5 rounded-full bg-slate-100 text-slate-700 border-slate-200 shadow-none"
            >
              {requestData.category_label || requestData.category}
            </Badge>

            {tagsList.map((tag, idx) => (
              <span
                key={idx}
                className={`text-xs font-medium ${TAG_COLORS[idx % TAG_COLORS.length]}`}
              >
                #{tag}
              </span>
            ))}
          </div>
        </div>

        {/* BOTÕES DE AÇÃO (VOTE + EDIT) */}
        <div className="flex items-center gap-2.5 shrink-0 sm:pt-6">
          <Button
            type="button"
            variant="outline"
            onClick={handleToggleVote}
            disabled={voting}
            className={`border-slate-200 gap-2 ${
              requestData.has_voted
                ? 'bg-blue-50 border-blue-300 text-blue-700 hover:bg-blue-100'
                : 'bg-white text-slate-800 hover:border-blue-300'
            }`}
          >
            <span className="text-xs">▲</span>
            <span>Vote · {requestData.votes_count ?? 0}</span>
          </Button>

          {requestData.can_edit && (
            <Button
              type="button"
              onClick={() => onEdit && onEdit(requestData)}
              className="bg-blue-600 hover:bg-blue-700 text-white"
            >
              Edit
            </Button>
          )}
        </div>
      </div>

      {/* GRID PRINCIPAL */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* COLUNA ESQUERDA */}
        <div className="lg:col-span-2 space-y-6">
          {/* CARTÃO DESCRIPTION */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-5">
            <h2 className="text-base font-semibold text-slate-900">Description</h2>

            <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">
              {requestData.description}
            </p>

            {/* ANEXO */}
            {requestData.attachment && (
              <div className="pt-1">
                {isImageAttachment(requestData.attachment) ? (
                  <a
                    href={requestData.attachment}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block rounded-lg border border-slate-200 overflow-hidden bg-slate-50 hover:border-blue-300 transition-colors"
                  >
                    <img
                      src={requestData.attachment}
                      alt="Request attachment"
                      className="max-h-48 object-contain"
                    />
                  </a>
                ) : (
                  <a
                    href={requestData.attachment}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 hover:border-blue-300 hover:text-blue-600"
                  >
                    <FileText className="w-4 h-4 text-blue-600" />
                    <span>{requestData.attachment.split('/').pop()}</span>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                  </a>
                )}
              </div>
            )}

            <p className="text-xs text-slate-400 pt-1">
              Submitted by {requestData.author_name || 'Anonymous'} on{' '}
              {formatShortDate(requestData.created_at)}
            </p>
          </div>

          {/* CARTÃO DE ABAS (COMMENTS / VERSIONS / ACTIVITY) */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-5">
            <div className="flex items-center gap-6 border-b border-slate-200">
              <button
                type="button"
                onClick={() => setActiveTab('comments')}
                className={`pb-3 text-sm font-medium border-b-2 transition-colors -mb-px ${
                  activeTab === 'comments'
                    ? 'border-blue-600 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                Comments ({totalCommentsCount})
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('versions')}
                className={`pb-3 text-sm font-medium border-b-2 transition-colors -mb-px ${
                  activeTab === 'versions'
                    ? 'border-blue-600 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                Versions ({versions.length})
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('activity')}
                className={`pb-3 text-sm font-medium border-b-2 transition-colors -mb-px ${
                  activeTab === 'activity'
                    ? 'border-blue-600 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                Activity
              </button>
            </div>

            {/* ABA COMMENTS COM SUBCOMENTÁRIOS */}
            {activeTab === 'comments' && (
              <div className="space-y-5">
                {comments.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">
                    No comments yet. Start the discussion below.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {comments.map((comment, idx) => (
                      <div key={comment.id} className="py-4 first:pt-0 space-y-3">
                        {/* COMENTÁRIO PRINCIPAL */}
                        <div className="flex items-start gap-3">
                          <div
                            className={`w-8 h-8 rounded-full text-white text-xs font-semibold flex items-center justify-center shrink-0 ${
                              AVATAR_COLORS[idx % AVATAR_COLORS.length]
                            }`}
                          >
                            {getInitials(comment.author_name)}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-semibold text-slate-900">
                                {comment.author_name}
                              </span>
                              <span className="text-slate-400">
                                · {formatRelativeTime(comment.created_at)}
                              </span>
                            </div>

                            <p className="text-sm text-slate-700 mt-1 whitespace-pre-line">
                              {renderCommentContent(comment.content)}
                            </p>

                            {/* BOTÕES REPLY E DELETE DEBAIXO DA MENSAGEM */}
                            <div className="mt-2 flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openInlineReply(comment.id, comment.author_name)}
                                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 bg-blue-50/70 hover:bg-blue-100/80 px-2.5 py-1 rounded-md transition-colors"
                              >
                                <CornerUpLeft className="w-3.5 h-3.5" />
                                <span>Reply</span>
                              </button>

                              {comment.can_delete && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteComment(comment.id)}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-red-600 hover:bg-red-50 px-2 py-1 rounded-md transition-colors"
                                  title="Delete comment"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* SUBCOMENTÁRIOS INDENTADOS DEBAIXO DO COMENTÁRIO */}
                        {comment.replies && comment.replies.length > 0 && (
                          <div className="ml-8 pl-4 border-l-2 border-slate-200 space-y-3 pt-1">
                            {comment.replies.map((reply, rIdx) => (
                              <div key={reply.id} className="flex items-start gap-2.5">
                                <div
                                  className={`w-7 h-7 rounded-full text-white text-[11px] font-semibold flex items-center justify-center shrink-0 ${
                                    AVATAR_COLORS[(idx + rIdx + 1) % AVATAR_COLORS.length]
                                  }`}
                                >
                                  {getInitials(reply.author_name)}
                                </div>
                                <div className="flex-1 min-w-0 bg-slate-50/80 rounded-lg px-3.5 py-2.5 border border-slate-100">
                                  <div className="flex items-center gap-2 text-xs">
                                    <span className="font-semibold text-slate-900">
                                      {reply.author_name}
                                    </span>
                                    <span className="text-slate-400">
                                      · {formatRelativeTime(reply.created_at)}
                                    </span>
                                  </div>

                                  <p className="text-sm text-slate-700 mt-1 whitespace-pre-line">
                                    {renderCommentContent(reply.content)}
                                  </p>

                                  <div className="mt-1.5 flex items-center gap-3">
                                    <button
                                      type="button"
                                      onClick={() => openInlineReply(comment.id, reply.author_name)}
                                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-700"
                                    >
                                      <CornerUpLeft className="w-3 h-3" />
                                      <span>Reply</span>
                                    </button>

                                    {reply.can_delete && (
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteComment(reply.id, comment.id)}
                                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-red-600 transition-colors"
                                        title="Delete reply"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                        <span>Delete</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* CAIXA DE RESPOSTA INLINE LOGO DEBAIXO DO COMENTÁRIO */}
                        {replyingTo?.commentId === comment.id && (
                          <div className="ml-8 pl-4 border-l-2 border-blue-300 pt-1 space-y-2">
                            <div className="flex items-center justify-between text-xs text-slate-500">
                              <span>
                                Replying to{' '}
                                <strong className="text-slate-700">{replyingTo.authorName}</strong>
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyingTo(null);
                                  setReplyText('');
                                  setMentionContext(null);
                                }}
                                className="text-slate-400 hover:text-slate-600 inline-flex items-center gap-1"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>Cancel</span>
                              </button>
                            </div>

                            {renderMentionDropdown('reply')}

                            <Textarea
                              ref={replyInputRef}
                              placeholder="Write a reply... (type @ to mention someone)"
                              value={replyText}
                              onChange={handleReplyTextChange}
                              onKeyDown={(e) => handleTextKeyDown(e, 'reply')}
                              className="min-h-[70px] border-slate-200 resize-y text-sm"
                            />

                            <div className="flex justify-end gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setReplyingTo(null);
                                  setReplyText('');
                                  setMentionContext(null);
                                }}
                                className="border-slate-200 text-slate-600"
                              >
                                Cancel
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => handleAddReply(comment.id)}
                                disabled={postingReply || !replyText.trim()}
                                className="bg-blue-600 hover:bg-blue-700 text-white"
                              >
                                {postingReply ? 'Replying...' : 'Post reply'}
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* NOVO COMENTÁRIO PRINCIPAL */}
                <div className="pt-3 space-y-2.5 border-t border-slate-100">
                  <label className="block text-xs text-slate-500">
                    Add a comment (type @ to mention someone)
                  </label>

                  {renderMentionDropdown('main')}

                  <Textarea
                    ref={commentInputRef}
                    placeholder="Write a comment..."
                    value={newComment}
                    onChange={handleMainCommentChange}
                    onKeyDown={(e) => handleTextKeyDown(e, 'main')}
                    className="min-h-[84px] border-slate-200 resize-y"
                  />
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      onClick={handleAddComment}
                      disabled={postingComment || !newComment.trim()}
                      className="bg-blue-600 hover:bg-blue-700 text-white"
                    >
                      {postingComment ? 'Posting...' : 'Comment'}
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* ABA VERSIONS */}
            {activeTab === 'versions' && (
              <VersionList versions={versions} />
            )}

            {/* ABA ACTIVITY */}
            {activeTab === 'activity' && (
              <div>
                {activities.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">No activity recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {activities.map((item) => (
                      <div
                        key={item.id}
                        className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4 text-sm"
                      >
                        <span className="text-slate-700">{item.description}</span>
                        <span className="text-xs text-slate-400 whitespace-nowrap">
                          {formatRelativeTime(item.created_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* COLUNA DIREITA (SIDEBAR) */}
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Details</h2>

            <div className="divide-y divide-slate-100 text-sm">
              {/* STATUS */}
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-slate-500">Status</span>
                {requestData.can_change_status ? (
                  <Select
                    value={requestData.status}
                    onValueChange={handleStatusChange}
                    disabled={updatingStatus}
                  >
                    <SelectTrigger className="w-[155px] h-9 bg-white border-slate-200 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-white border border-slate-200 shadow-lg z-50">
                      <SelectItem value="new">New</SelectItem>
                      <SelectItem value="under_review">Under review</SelectItem>
                      <SelectItem value="approved">Approved</SelectItem>
                      <SelectItem value="rejected">Rejected</SelectItem>
                      <SelectItem value="planned">Planned</SelectItem>
                      <SelectItem value="in_progress">In progress</SelectItem>
                      <SelectItem value="completed">Completed</SelectItem>
                    </SelectContent>
                  </Select>
                ) : (
                  <Badge
                    variant="outline"
                    className={`text-xs font-medium px-2.5 py-0.5 rounded-full border shadow-none ${
                      STATUS_STYLES[requestData.status] || STATUS_STYLES.new
                    }`}
                  >
                    {requestData.status_label || requestData.status}
                  </Badge>
                )}
              </div>

              {/* AUTHOR */}
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-slate-500">Author</span>
                <span className="font-medium text-slate-800">
                  {requestData.author_name || 'Anonymous'}
                </span>
              </div>

              {/* IMPACT */}
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-slate-500">Impact</span>
                <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-slate-100 text-slate-500">
                  Pending
                </span>
              </div>

              {/* EFFORT */}
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-slate-500">Effort</span>
                <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-slate-100 text-slate-500">
                  Pending
                </span>
              </div>

              {/* ASSIGNED TEAM (P12) */}
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-slate-500">Assigned team</span>
                {requestData.can_change_status ? (
                  <Select
                    value={requestData.assigned_team ? String(requestData.assigned_team) : 'unassigned'}
                    onValueChange={handleTeamChange}
                    disabled={updatingStatus}
                  >
                    <SelectTrigger className="w-[155px] h-9 bg-white border-slate-200 text-sm">
                      <SelectValue placeholder="Unassigned" />
                    </SelectTrigger>
                    <SelectContent className="bg-white border border-slate-200 shadow-lg z-50">
                      <SelectItem value="unassigned">Unassigned</SelectItem>
                      {teamOptions.map((team) => (
                        <SelectItem key={team.id} value={String(team.id)}>{team.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="text-slate-700">{requestData.assigned_team_name || 'Unassigned'}</span>
                )}
              </div>

              {/* TARGET RELEASE (PLACEHOLDER) */}
              <div className="py-3 pb-0 flex items-center justify-between gap-3">
                <span className="text-slate-500">Target release</span>
                <Select disabled value="none">
                  <SelectTrigger className="w-[155px] h-9 bg-slate-50 border-slate-200 text-slate-500 text-sm">
                    <SelectValue placeholder="—" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">—</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {/* CARTÃO TRACEABILITY */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Traceability</h2>
              <p className="text-xs text-slate-400 mt-1">
                Request → user stories → implementation
              </p>
            </div>

            {stories.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-3.5 text-xs text-slate-500">
                {isTeam ? 'No user stories linked yet.' : 'User stories are only visible to the product team.'}
              </div>
            ) : (
              <ul className="space-y-2">
                {stories.map((story) => (
                  <li key={story.id}>
                    <button
                      type="button"
                      onClick={() => onOpenStory(requestId, story.id)}
                      className="w-full rounded-lg border border-slate-200 p-3 text-left text-xs hover:bg-slate-50"
                    >
                      <span className="block font-semibold text-slate-900">
                        {story.code} · {story.goal}
                      </span>
                      <span className="text-slate-500">{story.status_label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {storyError && (
              <p role="alert" className="text-xs text-red-700">
                {storyError}
              </p>
            )}

            <Button
              type="button"
              variant="outline"
              disabled={!canGenerate || generating || !STORY_STATUSES.includes(requestData.status)}
              title={
                STORY_STATUSES.includes(requestData.status)
                  ? 'Product Owner, Scrum Master or administrator'
                  : 'The request must be approved first'
              }
              onClick={generateStories}
              className="w-full border-slate-200 text-slate-700 bg-white"
            >
              {generating ? 'Generating...' : 'Generate user stories'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}