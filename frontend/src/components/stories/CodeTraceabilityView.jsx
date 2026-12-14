import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, MessageSquare } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const API_BASE_URL = 'http://localhost:8000/api';

const TABS = [
  { id: 'details', label: 'Details' },
  { id: 'comments', label: 'Comments' },
  { id: 'development', label: 'Development' },
  { id: 'history', label: 'History' },
];

export default function CodeTraceabilityView({ initialStoryId = null, onBack, onOpenFullStory }) {
  const { token } = useAuth();

  const [storyOptions, setStoryOptions] = useState([]);
  const [selectedId, setSelectedId] = useState(initialStoryId ? String(initialStoryId) : '');
  const [storyDetail, setStoryDetail] = useState(null);
  const [activeTab, setActiveTab] = useState('development');
  const [loading, setLoading] = useState(true);
  const [syncText, setSyncText] = useState('Synced 2 min ago via webhooks');
  const [syncing, setSyncing] = useState(false);
  const [externalUrl, setExternalUrl] = useState('');
  const [addingLink, setAddingLink] = useState(false);
  const [commentBody, setCommentBody] = useState('');
  const [addingComment, setAddingComment] = useState(false);
  const [error, setError] = useState('');

  const loadStoryList = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE_URL}/traceability/`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const list = await res.json();
        setStoryOptions(list);
        setSelectedId((prev) => {
          if (prev && list.some((item) => String(item.id) === String(prev))) return String(prev);
          return list[0] ? String(list[0].id) : '';
        });
      }
    } catch (err) {
      console.error('Erro ao carregar lista de histórias:', err);
    } finally {
      setLoading(false);
    }
  }, [token]);

  const loadStoryDetail = useCallback(
    async (id) => {
      if (!token || !id) return;
      setError('');
      try {
        const res = await fetch(`${API_BASE_URL}/traceability/${id}/`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          setStoryDetail(await res.json());
        }
      } catch (err) {
        console.error('Erro ao carregar detalhes de rastreabilidade:', err);
      }
    },
    [token]
  );

  useEffect(() => {
    loadStoryList();
  }, [loadStoryList]);

  useEffect(() => {
    if (selectedId) loadStoryDetail(selectedId);
  }, [selectedId, loadStoryDetail]);

  const handleResync = async () => {
    if (!selectedId || syncing) return;
    setSyncing(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/traceability/${selectedId}/code-links/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'resync' }),
      });
      if (res.ok) {
        setStoryDetail(await res.json());
        setSyncText('Synced just now via webhooks');
      }
    } catch (err) {
      console.error('Erro ao sincronizar:', err);
    } finally {
      setSyncing(false);
    }
  };

  const handleAddExternalLink = async (e) => {
    e.preventDefault();
    const cleanUrl = externalUrl.trim();
    if (!selectedId || !cleanUrl || addingLink) return;
    setAddingLink(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/traceability/${selectedId}/code-links/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ url: cleanUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setStoryDetail(data);
        setExternalUrl('');
      } else {
        setError(data.detail || 'Could not add external link.');
      }
    } catch (err) {
      console.error('Erro ao adicionar link externo:', err);
    } finally {
      setAddingLink(false);
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    if (!selectedId || !commentBody.trim() || addingComment) return;
    setAddingComment(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/traceability/${selectedId}/comments/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ body: commentBody }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setStoryDetail(data);
        setCommentBody('');
      } else {
        setError(data.detail || 'Could not add comment.');
      }
    } catch (err) {
      console.error('Erro ao adicionar comentário:', err);
    } finally {
      setAddingComment(false);
    }
  };

  if (loading) {
    return <div className="text-sm text-slate-500">Loading story traceability...</div>;
  }

  const prAndBranches = storyDetail
    ? storyDetail.code_links.filter((l) => l.artifact_type === 'pr' || l.artifact_type === 'branch')
    : [];
  const commits = storyDetail
    ? storyDetail.code_links.filter((l) => l.artifact_type === 'commit')
    : [];

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Voltar às User Stories */}
      <div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900"
        >
          <ArrowLeft size={14} />
          <span>Back to user stories</span>
        </button>
      </div>

      {/* Cabeçalho UC-DEV-04 + Seletor à direita */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900">
              {storyDetail ? `${storyDetail.code} · ${storyDetail.goal}` : 'Code traceability'}
            </h1>
            <span className="px-2 py-0.5 text-xs font-semibold rounded bg-blue-50 text-blue-700 border border-blue-100">
              UC-DEV-04
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-1">Story detail · tab &ldquo;Development&rdquo;.</p>
        </div>

        {storyOptions.length > 0 && (
          <select
            aria-label="Select user story"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="h-10 min-w-[260px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-800 shadow-sm"
          >
            {storyOptions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.code} · {item.goal}
              </option>
            ))}
          </select>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}

      {!storyDetail ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          No user stories available yet. Create a user story first.
        </div>
      ) : (
        <>
          {/* Separadores: Details | Comments | Development | History */}
          <div className="border-b border-slate-200 flex items-center gap-8">
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`pb-3 text-sm font-semibold border-b-2 transition-colors ${
                    isActive
                      ? 'border-blue-600 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* 1. Tab Details */}
          {activeTab === 'details' && (
            <div className="bg-white rounded-xl border border-slate-200 px-6 py-5 text-sm text-slate-600">
              <span>Details: {storyDetail.sentence} </span>
              <button
                type="button"
                onClick={() => onOpenFullStory(storyDetail)}
                className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
              >
                <span>Open the full user story</span>
                <ArrowRight size={14} />
              </button>
            </div>
          )}

          {/* 2. Tab Comments */}
          {activeTab === 'comments' && (
            <div className="space-y-4">
              <div className="bg-white rounded-xl border border-slate-200 px-6 py-5 text-sm text-slate-600">
                <span>Comments: {storyDetail.comments_summary} </span>
                <button
                  type="button"
                  onClick={() => onOpenFullStory(storyDetail)}
                  className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
                >
                  <span>Open the full user story</span>
                  <ArrowRight size={14} />
                </button>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                {storyDetail.comments.length > 0 && (
                  <div className="space-y-2.5">
                    {storyDetail.comments.map((c) => (
                      <div key={c.id} className="p-3 rounded-lg bg-slate-50 border border-slate-100 text-sm">
                        <div className="flex justify-between text-xs text-slate-500 mb-1">
                          <span className="font-semibold text-slate-800">{c.author}</span>
                          <span>{c.created_at}</span>
                        </div>
                        <p className="text-slate-700">{c.body}</p>
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={handleAddComment} className="flex gap-2">
                  <input
                    type="text"
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder="Add a comment to this user story..."
                    className="flex-1 h-10 rounded-lg border border-slate-200 px-3 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={addingComment}
                    className="px-4 h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <MessageSquare size={14} /> Add comment
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* 3. Tab Development */}
          {activeTab === 'development' && (
            <div className="space-y-5">
              {/* Barra GitHub connected + Re-sync */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="px-3 py-1 rounded-full bg-slate-900 text-white text-xs font-semibold">
                    GitHub connected
                  </span>
                  <span className="text-xs text-slate-500">
                    {syncText} · commits must include &ldquo;{storyDetail.code}&rdquo;
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleResync}
                  disabled={syncing}
                  className="px-3.5 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800"
                >
                  {syncing ? 'Syncing...' : 'Re-sync'}
                </button>
              </div>

              {/* Cartões: Pull requests & branches | Commits */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
                {/* Esquerda: Pull requests & branches */}
                <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 mb-3">Pull requests &amp; branches</h2>
                    {prAndBranches.length === 0 ? (
                      <p className="text-xs text-slate-500 py-6">
                        No pull requests or branches linked yet. Paste a GitHub URL below or click &ldquo;Re-sync&rdquo;.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {prAndBranches.map((item) => {
                          const isPr = item.artifact_type === 'pr';
                          const targetUrl = item.url || `https://github.com/search?q=${encodeURIComponent(item.reference)}`;
                          return (
                            <div key={item.id} className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2.5 flex-wrap min-w-0">
                                <span
                                  className={`px-2.5 py-0.5 rounded-full text-xs font-semibold shrink-0 ${
                                    isPr
                                      ? 'bg-blue-50 text-blue-700'
                                      : 'bg-stone-100 text-slate-700'
                                  }`}
                                >
                                  {isPr ? item.reference : 'branch'}
                                </span>
                                <span className="text-xs font-bold text-slate-900 truncate">
                                  {isPr ? item.title : item.reference}
                                </span>
                                <span className="text-xs text-slate-500 truncate">
                                  {isPr ? `by ${item.author} · ${item.status}` : item.title}
                                </span>
                              </div>

                              <a
                                href={targetUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 px-3 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 shrink-0"
                              >
                                <span>Open</span>
                                <ArrowUpRight size={13} />
                              </a>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Direita: Commits */}
                <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 mb-3">Commits</h2>
                    {commits.length === 0 ? (
                      <p className="text-xs text-slate-500 py-6">
                        No commits linked yet. Include &ldquo;{storyDetail.code}&rdquo; in commit messages or paste a commit URL below.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {commits.map((commit) => {
                          const targetUrl = commit.url || `https://github.com/search?q=${encodeURIComponent(commit.reference)}`;
                          return (
                            <div key={commit.id} className="py-2.5 first:pt-1 flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <code className="px-2.5 py-1 rounded-md bg-stone-100 text-slate-700 font-mono text-xs shrink-0">
                                  {commit.reference}
                                </code>
                                <span className="text-xs font-medium text-slate-800 truncate">
                                  {commit.title}
                                </span>
                              </div>

                              <a
                                href={targetUrl}
                                target="_blank"
                                rel="noreferrer"
                                title="Open commit in new tab"
                                className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 inline-flex items-center justify-center text-slate-700 shrink-0"
                              >
                                <ArrowUpRight size={14} />
                              </a>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <p className="text-xs text-slate-400 pt-4">
                    Links open in a new tab so the story stays open.
                  </p>
                </div>
              </div>

              {/* Cartão inferior: External links */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">External links</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    If the automatic link fails, paste a commit or pull request URL.
                  </p>
                </div>

                <form onSubmit={handleAddExternalLink} className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="url"
                    value={externalUrl}
                    onChange={(e) => setExternalUrl(e.target.value)}
                    placeholder="https://github.com/.../pull/..."
                    required
                    className="flex-1 h-10 rounded-lg border border-slate-200 px-3.5 text-sm text-slate-800 placeholder:text-slate-400"
                  />
                  <button
                    type="submit"
                    disabled={addingLink}
                    className="px-6 h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shrink-0"
                  >
                    {addingLink ? 'Adding...' : 'Add'}
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* 4. Tab History */}
          {activeTab === 'history' && (
            <div className="space-y-4">
              <div className="bg-white rounded-xl border border-slate-200 px-6 py-5 text-sm text-slate-600">
                <span>History: {storyDetail.history_summary}. </span>
                <button
                  type="button"
                  onClick={() => onOpenFullStory(storyDetail)}
                  className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
                >
                  <span>Open the full user story</span>
                  <ArrowRight size={14} />
                </button>
              </div>

              {storyDetail.history.length > 0 && (
                <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {storyDetail.history.map((h) => (
                    <div key={h.id} className="px-6 py-3 flex items-center justify-between gap-4 text-xs">
                      <span className="text-slate-800 font-medium">{h.action}</span>
                      <span className="text-slate-400">
                        {h.actor} · {h.full_date}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}