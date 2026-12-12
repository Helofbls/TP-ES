import React, { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  Search,
  SlidersHorizontal,
  FolderOpen,
  Paperclip,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Input } from './ui/input';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './ui/table';

const API_REQUESTS_URL = 'http://localhost:8000/api/requests/';

const STATUS_STYLES = {
  new: 'bg-slate-100 text-slate-700 border-slate-200',
  under_review: 'bg-amber-100/80 text-amber-800 border-amber-200',
  rejected: 'bg-red-100/80 text-red-800 border-red-200',
  approved: 'bg-blue-100/80 text-blue-800 border-blue-200',
  planned: 'bg-purple-100/80 text-purple-800 border-purple-200',
  in_progress: 'bg-indigo-100/80 text-indigo-800 border-indigo-200',
  completed: 'bg-emerald-100/80 text-emerald-800 border-emerald-200',
};

const CATEGORY_STYLES = {
  feature: 'bg-blue-50 text-blue-700 border-blue-200',
  bug: 'bg-red-50 text-red-700 border-red-200',
  enhancement: 'bg-purple-50 text-purple-700 border-purple-200',
  ui_ux: 'bg-pink-50 text-pink-700 border-pink-200',
  reporting: 'bg-slate-200/70 text-slate-700 border-slate-300/60',
  integration: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  performance: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  other: 'bg-slate-100 text-slate-700 border-slate-200',
};

const TAG_COLORS = [
  'text-blue-600',
  'text-purple-600',
  'text-emerald-600',
  'text-pink-600',
  'text-indigo-600',
  'text-amber-600',
];

export default function FeatureRequestList({ onNewRequest, onSelectRequest }) {
  const { token } = useAuth();

  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortBy, setSortBy] = useState('votes');
  const [votingIds, setVotingIds] = useState({});

  useEffect(() => {
    let isMounted = true;

    const fetchRequests = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(API_REQUESTS_URL, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!response.ok) {
          throw new Error('Não foi possível carregar os pedidos.');
        }

        const data = await response.json();
        if (isMounted) {
          setRequests(Array.isArray(data) ? data : []);
        }
      } catch (err) {
        if (isMounted) {
          setError(err.message || 'Erro de ligação ao servidor.');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    if (token) {
      fetchRequests();
    }

    return () => {
      isMounted = false;
    };
  }, [token]);

  const handleToggleVote = async (e, requestId) => {
    e.stopPropagation();
    if (votingIds[requestId]) return;

    setVotingIds((prev) => ({ ...prev, [requestId]: true }));

    try {
      const response = await fetch(`${API_REQUESTS_URL}${requestId}/vote/`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (response.ok) {
        const result = await response.json();
        setRequests((prev) =>
          prev.map((item) =>
            item.id === requestId
              ? {
                  ...item,
                  has_voted: result.voted,
                  votes_count: result.votes_count,
                }
              : item
          )
        );
      }
    } finally {
      setVotingIds((prev) => ({ ...prev, [requestId]: false }));
    }
  };

  const filteredRequests = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return requests
      .filter((req) => {
        if (statusFilter !== 'all' && req.status !== statusFilter) return false;
        if (categoryFilter !== 'all' && req.category !== categoryFilter) return false;

        if (!query) return true;
        const searchable = `${req.title} ${req.description} ${req.tags || ''} ${
          req.author_name || ''
        }`.toLowerCase();
        return searchable.includes(query);
      })
      .sort((a, b) => {
        if (sortBy === 'votes') {
          const diff = (b.votes_count ?? 0) - (a.votes_count ?? 0);
          if (diff !== 0) return diff;
        }
        return new Date(b.created_at) - new Date(a.created_at);
      });
  }, [requests, searchQuery, statusFilter, categoryFilter, sortBy]);

  const formatDate = (isoString) => {
    if (!isoString) return '';
    return new Date(isoString).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
    });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* CABEÇALHO */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Feature Requests</h1>
          <p className="text-sm text-slate-500 mt-1">
            Browse ideas, vote on what matters most, or submit a new request.
          </p>
        </div>

        <Button
          type="button"
          onClick={onNewRequest}
          className="bg-blue-600 hover:bg-blue-700 text-white gap-2 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          New request
        </Button>
      </div>

      {/* BARRA DE PESQUISA E FILTROS */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            placeholder="Search by title, description, tags..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 border-slate-200"
          />
        </div>

        <div className="flex flex-wrap sm:flex-nowrap gap-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-full sm:w-[160px] bg-white border-slate-200">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent className="bg-white border border-slate-200 shadow-lg z-50">
              <SelectItem value="all">Status: all</SelectItem>
              <SelectItem value="new">New</SelectItem>
              <SelectItem value="under_review">Under review</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="planned">Planned</SelectItem>
              <SelectItem value="in_progress">In progress</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
            </SelectContent>
          </Select>

          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="w-full sm:w-[170px] bg-white border-slate-200">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent className="bg-white border border-slate-200 shadow-lg z-50">
              <SelectItem value="all">Category: all</SelectItem>
              <SelectItem value="feature">New Feature</SelectItem>
              <SelectItem value="bug">Bug / Error</SelectItem>
              <SelectItem value="enhancement">Enhancement</SelectItem>
              <SelectItem value="ui_ux">UI / UX</SelectItem>
              <SelectItem value="reporting">Reporting</SelectItem>
              <SelectItem value="integration">Integration</SelectItem>
              <SelectItem value="performance">Performance</SelectItem>
              <SelectItem value="other">Other</SelectItem>
            </SelectContent>
          </Select>

          <Select value={sortBy} onValueChange={setSortBy}>
            <SelectTrigger className="w-full sm:w-[160px] bg-white border-slate-200">
              <div className="flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
                <SelectValue />
              </div>
            </SelectTrigger>
            <SelectContent className="bg-white border border-slate-200 shadow-lg z-50">
              <SelectItem value="votes">Most voted</SelectItem>
              <SelectItem value="newest">Newest first</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* TABELA DE PEDIDOS */}
      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-sm text-slate-500 shadow-sm">
          A carregar pedidos...
        </div>
      ) : error ? (
        <div className="bg-white rounded-xl border border-red-200 p-8 text-center text-sm text-red-600 shadow-sm">
          {error}
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center space-y-3 shadow-sm">
          <FolderOpen className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-medium text-slate-900">No feature requests found</p>
          <p className="text-xs text-slate-500">
            {requests.length === 0
              ? 'Be the first to submit a feature idea for the product.'
              : 'Try clearing or adjusting your search filters.'}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <Table>
            <TableHeader className="bg-slate-50/80">
              <TableRow className="hover:bg-transparent border-slate-200">
                <TableHead className="w-[96px] text-xs font-semibold text-slate-500 uppercase tracking-wider text-center py-3.5">
                  Votes
                </TableHead>
                <TableHead className="text-xs font-semibold text-slate-500 uppercase tracking-wider py-3.5">
                  Request
                </TableHead>
                <TableHead className="text-xs font-semibold text-slate-500 uppercase tracking-wider py-3.5">
                  Category
                </TableHead>
                <TableHead className="text-xs font-semibold text-slate-500 uppercase tracking-wider py-3.5">
                  Status
                </TableHead>
                <TableHead className="text-xs font-semibold text-slate-500 uppercase tracking-wider py-3.5">
                  Author
                </TableHead>
                <TableHead className="text-xs font-semibold text-slate-500 uppercase tracking-wider py-3.5">
                  Submitted
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRequests.map((req) => {
                const tagsList = (req.tags || '')
                  .split(',')
                  .map((t) => t.trim())
                  .filter(Boolean);

                return (
                  <TableRow
                    key={req.id}
                    onClick={() => onSelectRequest && onSelectRequest(req.id)}
                    className="border-slate-100 cursor-pointer hover:bg-slate-50/60 transition-colors"
                  >
                    {/* VOTES */}
                    <TableCell className="py-4 px-4 text-center">
                      <button
                        type="button"
                        onClick={(e) => handleToggleVote(e, req.id)}
                        disabled={votingIds[req.id]}
                        className={`inline-flex flex-col items-center justify-center w-[54px] h-[54px] rounded-xl border transition-colors ${
                          req.has_voted
                            ? 'bg-blue-50 border-blue-300 text-blue-700'
                            : 'bg-white border-slate-200 text-slate-800 hover:border-blue-300 hover:text-blue-600'
                        }`}
                        title={req.has_voted ? 'Remove vote' : 'Upvote this request'}
                      >
                        <span className="text-[10px] leading-none mb-1">▲</span>
                        <span className="text-sm font-bold leading-none">
                          {req.votes_count ?? 0}
                        </span>
                      </button>
                    </TableCell>

                    {/* REQUEST (TÍTULO, DESCRIÇÃO, TAGS) */}
                    <TableCell className="py-4 max-w-md">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900 text-sm">
                            {req.title}
                          </span>
                          {req.attachment && (
                            <Paperclip
                              className="w-3.5 h-3.5 text-slate-400 shrink-0"
                              title="Has attachment"
                            />
                          )}
                        </div>
                        <p className="text-xs text-slate-500 truncate">
                          {req.description}
                        </p>
                        {tagsList.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-0.5">
                            {tagsList.map((tag, idx) => (
                              <span
                                key={idx}
                                className={`text-xs font-medium ${
                                  TAG_COLORS[idx % TAG_COLORS.length]
                                }`}
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </TableCell>

                    {/* CATEGORY */}
                    <TableCell className="py-4 whitespace-nowrap">
                      <Badge
                        variant="outline"
                        className={`text-xs font-medium px-3 py-1 rounded-full border shadow-none ${
                          CATEGORY_STYLES[req.category] || CATEGORY_STYLES.other
                        }`}
                      >
                        {req.category_label || req.category}
                      </Badge>
                    </TableCell>

                    {/* STATUS */}
                    <TableCell className="py-4 whitespace-nowrap">
                      <Badge
                        variant="outline"
                        className={`text-xs font-medium px-3 py-1 rounded-full border shadow-none ${
                          STATUS_STYLES[req.status] || STATUS_STYLES.new
                        }`}
                      >
                        {req.status_label || req.status}
                      </Badge>
                    </TableCell>

                    {/* AUTHOR */}
                    <TableCell className="py-4 text-sm text-slate-700 whitespace-nowrap">
                      {req.author_name || 'Anonymous'}
                    </TableCell>

                    {/* SUBMITTED */}
                    <TableCell className="py-4 text-sm text-slate-500 whitespace-nowrap">
                      {formatDate(req.created_at)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}