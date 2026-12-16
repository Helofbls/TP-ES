import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { timeAgo } from './NotificationsPage';

// P24 - Notificações: impedimentos (UC-SM-08)
const API_URL = 'http://localhost:8000/api/';

const TABS = [
  { id: 'all', label: 'All', kind: null },
  { id: 'blocker', label: 'Impediments', kind: 'blocker' },
  { id: 'mention', label: 'Mentions', kind: 'mention' },
  { id: 'status', label: 'Status', kind: 'status' },
];

const KIND_LABELS = {
  blocker: '⚠ Blocker',
  mention: 'Mention',
  status: 'Status',
  comment: 'Comment',
};

const ALERTS = [
  { key: 'notify_impediments', label: 'Impediments & critical changes' },
  { key: 'inapp_enabled', label: 'In-app (bell with red counter)' },
  { key: 'email_enabled', label: 'Email' },
];

// Avisa o Layout (sino e contador) de que as notificações mudaram
const announceChange = () => window.dispatchEvent(new Event('notifications-changed'));

export default function ImpedimentsPage({ onOpenRequest = () => {} }) {
  const { token } = useAuth();
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  const [items, setItems] = useState([]);
  const [alerts, setAlerts] = useState(null);
  const [channel, setChannel] = useState('');
  const [tab, setTab] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [push, setPush] = useState('');
  const [simulating, setSimulating] = useState(false);

  const loadItems = useCallback(async () => {
    const res = await fetch(`${API_URL}notifications/`, { headers: authHeaders });
    if (!res.ok) throw new Error();
    setItems(await res.json());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const [listRes, alertsRes] = await Promise.all([
          fetch(`${API_URL}notifications/`, { headers: authHeaders }),
          fetch(`${API_URL}notification-preferences/alerts/`, { headers: authHeaders }),
        ]);
        if (!listRes.ok) throw new Error();
        const list = await listRes.json();
        const settings = alertsRes.ok ? await alertsRes.json() : null;
        if (cancelled) return;
        setItems(list);
        setAlerts(settings);
        setChannel(settings ? settings.slack_channel : '');
      } catch {
        if (!cancelled) setError('Could not load your notifications.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const activeKind = TABS.find((t) => t.id === tab).kind;
  const shown = items.filter((n) => !activeKind || n.kind === activeKind);
  const unreadCount = items.filter((n) => !n.is_read).length;
  const blockCount = items.filter((n) => n.kind === 'blocker' && !n.is_read).length;
  const affected = items.find((n) => n.kind === 'blocker' && n.feature_request);

  // ---------- Ler ----------
  const markRead = async (notification) => {
    if (notification.is_read) return;
    setItems((prev) => prev.map((n) => (n.id === notification.id ? { ...n, is_read: true } : n)));
    try {
      const res = await fetch(`${API_URL}notifications/${notification.id}/read/`, {
        method: 'POST',
        headers: authHeaders,
      });
      if (!res.ok) throw new Error();
      announceChange();
    } catch {
      setItems((prev) => prev.map((n) => (n.id === notification.id ? { ...n, is_read: false } : n)));
    }
  };

  const markAll = async () => {
    const before = items;
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    try {
      const res = await fetch(`${API_URL}notifications/mark-all-read/`, {
        method: 'POST',
        headers: authHeaders,
      });
      if (!res.ok) throw new Error();
      announceChange();
    } catch {
      setItems(before);
      setError('Could not mark all notifications as read.');
    }
  };

  // ---------- Novo impedimento ----------
  const simulateBlocker = async () => {
    setSimulating(true);
    setError('');
    setPush('');
    try {
      const res = await fetch(`${API_URL}impediments/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not create the impediment.');
      setPush(data.delivery);
      await loadItems();
      announceChange();
    } catch (err) {
      setError(err.message || 'Could not create the impediment.');
    } finally {
      setSimulating(false);
    }
  };

  // ---------- Alertas e integrações (guardam-se logo ao mexer) ----------
  const saveAlerts = async (changes) => {
    if (!alerts) return;
    const previous = alerts;
    setAlerts({ ...alerts, ...changes });
    setError('');
    try {
      const res = await fetch(`${API_URL}notification-preferences/alerts/`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(changes),
      });
      if (!res.ok) throw new Error();
      setAlerts(await res.json());
    } catch {
      setAlerts(previous);
      setChannel(previous.slack_channel);
      setError('Could not save your alert settings. Please try again.');
    }
  };

  const saveChannel = () => {
    const value = channel.trim();
    if (alerts && value !== alerts.slack_channel) saveAlerts({ slack_channel: value });
  };

  return (
    <div className="relative space-y-5">
      {/* Cabeçalho */}
      <a
        href="#notifications"
        className="absolute -top-6 left-0 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft size={14} />
        <span>Back to notifications</span>
      </a>

      <div className="!mt-0 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">Notifications - Impediments and channels</h1>
            <span data-testid="unread-chip" className="inline-flex h-6 items-center rounded-full bg-[#1b1b19] px-2.5 text-xs font-medium text-white">
              {unreadCount} unread
            </span>
          </div>
          <p className="text-sm text-slate-500">Critical events stand out from informational ones.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="bg-white" onClick={simulateBlocker} disabled={simulating}>
            Simulate new blocker
          </Button>
          <Button type="button" variant="outline" className="bg-white" onClick={markAll}>
            Mark all as read
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg bg-[#fbe3e0] px-4 py-3 text-sm text-[#8a1f14]">
          <AlertCircle size={16} /> {error}
        </div>
      )}

      <div className="grid items-start gap-5 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Lista */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div role="tablist" className="flex flex-wrap border-b border-slate-200 px-2">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex h-11 items-center px-4 text-sm font-medium border-b-2 -mb-px ${
                  tab === t.id
                    ? 'border-[#2b4fd6] text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {t.label}
                {t.id === 'blocker' && (
                  <span data-testid="blocker-count" className="ml-1.5 inline-flex h-6 items-center rounded-full bg-[#1b1b19] px-2.5 text-xs text-white">
                    {blockCount}
                  </span>
                )}
              </button>
            ))}
          </div>

          {loading ? (
            <p className="p-10 text-center text-sm text-slate-500">Loading...</p>
          ) : shown.length === 0 ? (
            <p className="p-10 text-center text-sm text-slate-500">
              You&rsquo;re all caught up &mdash; nothing in this view.
            </p>
          ) : (
            <ul>
              {shown.map((n) => {
                const blocker = n.kind === 'blocker';
                const background = n.is_read ? '#fff' : blocker ? '#fef3f1' : '#f4f6fe';
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => markRead(n)}
                      style={{ background, borderLeftColor: blocker ? '#c73b2f' : 'transparent' }}
                      className="flex w-full cursor-pointer items-start gap-3.5 border-0 border-l-4 border-t border-t-slate-200 px-[22px] py-4 text-left"
                    >
                      <span
                        aria-label={n.is_read ? 'Read' : 'Unread'}
                        className="mt-1.5 h-3 w-3 shrink-0 rounded-full"
                        style={{ background: n.is_read ? 'transparent' : blocker ? '#c73b2f' : '#2b4fd6' }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className={blocker && !n.is_read ? 'font-semibold' : ''}>{n.text}</div>
                        <div className="mt-0.5 text-xs text-slate-500">{timeAgo(n.created_at)}</div>
                      </div>
                      <span
                        className={`inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-xs font-medium ${
                          blocker ? 'bg-[#fbe3e0] text-[#8a1f14]' : 'bg-[#efefea] text-[#4b4b45]'
                        }`}
                      >
                        {KIND_LABELS[n.kind] || n.kind}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="flex flex-wrap gap-x-[18px] gap-y-2 border-t border-slate-200 px-[22px] py-3.5">
            <button
              type="button"
              disabled={!affected}
              onClick={() => affected && onOpenRequest(affected.feature_request)}
              className="font-medium text-[#2b4fd6] hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline"
            >
              Open the affected task →
            </button>
            <button
              type="button"
              disabled
              title="The dependency graph is not available yet"
              className="font-medium text-slate-400 cursor-not-allowed"
            >
              See dependencies →
            </button>
          </div>
        </div>

        {/* Definições */}
        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-1 rounded-xl border border-slate-200 bg-white p-[22px]">
            <h2 className="mb-1.5 text-base font-semibold text-slate-900">Alert settings</h2>
            {alerts ? (
              ALERTS.map(({ key, label }) => (
                <div key={key} className="flex min-h-[44px] items-center justify-between gap-3">
                  <span id={`alert-${key}`} className="text-sm text-slate-700">
                    {label}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={alerts[key]}
                    aria-labelledby={`alert-${key}`}
                    onClick={() => saveAlerts({ [key]: !alerts[key] })}
                    className={`relative h-[26px] w-11 shrink-0 rounded-full transition-colors ${
                      alerts[key] ? 'bg-[#2b4fd6]' : 'bg-[#cfcfc8]'
                    }`}
                  >
                    <span
                      className={`absolute top-[3px] left-[3px] h-5 w-5 rounded-full bg-white transition-transform ${
                        alerts[key] ? 'translate-x-[18px]' : ''
                      }`}
                    />
                  </button>
                </div>
              ))
            ) : (
              <p className="text-sm text-slate-500">Alert settings are not available right now.</p>
            )}
          </section>

          <section className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-[22px]">
            <h2 className="text-base font-semibold text-slate-900">External integrations</h2>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-slate-700">Slack</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!alerts}
                aria-pressed={!!alerts?.slack_connected}
                onClick={() => saveAlerts({ slack_connected: !alerts.slack_connected })}
                className={alerts?.slack_connected ? 'bg-[#2b4fd6] text-white hover:bg-[#2343b8] hover:text-white' : 'bg-white'}
              >
                {alerts?.slack_connected ? 'Connected' : 'Connect'}
              </Button>
            </div>
            {alerts?.slack_connected && (
              <div className="space-y-1.5">
                <Label htmlFor="slack-channel" className="text-xs font-medium text-slate-600">
                  Channel
                </Label>
                <Input
                  id="slack-channel"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value)}
                  onBlur={saveChannel}
                  placeholder="#team-blockers"
                  className="h-11 bg-white"
                />
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-slate-700">Microsoft Teams</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!alerts}
                aria-pressed={!!alerts?.teams_connected}
                onClick={() => saveAlerts({ teams_connected: !alerts.teams_connected })}
                className={alerts?.teams_connected ? 'bg-[#2b4fd6] text-white hover:bg-[#2343b8] hover:text-white' : 'bg-white'}
              >
                {alerts?.teams_connected ? 'Connected' : 'Connect'}
              </Button>
            </div>
            <p className="text-xs text-slate-500">
              The message includes a direct link to the impediment and arrives within 5 seconds.
            </p>
            {push && (
              <div role="status" className="flex items-center gap-2 rounded-lg bg-[#ddf1e4] px-4 py-3 text-[13px] text-[#175c32]">
                <CheckCircle2 size={16} className="shrink-0" /> {push}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
