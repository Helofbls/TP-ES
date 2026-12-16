import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AtSign,
  CheckCheck,
  MessageSquare,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { Button } from "../ui/button";

const API_URL = "http://localhost:8000/api/";

const TABS = [
  { id: "all", label: "All", kind: null },
  { id: "mention", label: "Mentions", kind: "mention" },
  { id: "status", label: "Status changes", kind: "status" },
  { id: "comment", label: "Comments", kind: "comment" },
  { id: "invite", label: "Invitations", kind: "invite" },
];

const KIND_LABELS = {
  mention: "Mention",
  status: "Status",
  comment: "Comment",
  invite: "Invitation",
};

const PREFERENCES = [
  { key: "email_enabled", label: "Email notifications" },
  { key: "notify_mentions", label: "Notify on @mentions" },
  { key: "notify_status", label: "Notify on status changes" },
  { key: "weekly_digest", label: "Weekly digest" },
];

// "10 min ago", "1 h ago", "Yesterday", "2 days ago"
export const timeAgo = (iso, now = new Date()) => {
  const then = new Date(iso);
  const minutes = Math.floor((now - then) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString("pt-PT");
};

// Avisa o Layout (sino e contador) de que as notificações mudaram
const announceChange = () =>
  window.dispatchEvent(new Event("notifications-changed"));

export default function NotificationsPage({
  onOpenRequest = () => {},
  onOpenTeam = () => {},
}) {
  const { token } = useAuth();
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("all");

  const [invitations, setInvitations] = useState({}); // convites pendentes, por id da equipa
  const [prefs, setPrefs] = useState(null);
  const [prefsError, setPrefsError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [listRes, prefsRes] = await Promise.all([
        fetch(`${API_URL}notifications/`, { headers: authHeaders }),
        fetch(`${API_URL}notification-preferences/`, { headers: authHeaders }),
      ]);
      if (!listRes.ok) throw new Error();
      setItems(await listRes.json());
      if (prefsRes.ok) setPrefs(await prefsRes.json());
      // Convites de equipa ainda por responder (se falhar, a lista mostra-se na mesma)
      const pending = await fetch(`${API_URL}team-invitations/`, { headers: authHeaders })
        .then((res) => (res && res.ok ? res.json() : []))
        .catch(() => []);
      const list = Array.isArray(pending) ? pending : pending.results || [];
      setInvitations(Object.fromEntries(list.map((inv) => [inv.team, inv])));
    } catch {
      setError("Could not load your notifications.");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const activeKind = TABS.find((t) => t.id === tab).kind;
  const shown = items.filter((n) => !activeKind || n.kind === activeKind);
  const unread = items.filter((n) => !n.is_read).length;

  // ---------- Marcar como lida ----------
  const markRead = async (notification) => {
    if (notification.is_read) return;
    setItems((prev) =>
      prev.map((n) => (n.id === notification.id ? { ...n, is_read: true } : n)),
    );
    try {
      const res = await fetch(
        `${API_URL}notifications/${notification.id}/read/`,
        {
          method: "POST",
          headers: authHeaders,
        },
      );
      if (!res.ok) throw new Error();
      announceChange();
    } catch {
      // Repõe o estado anterior se o servidor não confirmou
      setItems((prev) =>
        prev.map((n) =>
          n.id === notification.id ? { ...n, is_read: false } : n,
        ),
      );
    }
  };

  const markAllRead = async () => {
    const before = items;
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    try {
      const res = await fetch(`${API_URL}notifications/mark-all-read/`, {
        method: "POST",
        headers: authHeaders,
      });
      if (!res.ok) throw new Error();
      announceChange();
    } catch {
      setItems(before);
      setError("Could not mark all notifications as read.");
    }
  };

  // ---------- Responder a um convite de equipa ----------
  const respondInvitation = async (notification, answer) => {
    const invitation = invitations[notification.team];
    if (!invitation) return;
    try {
      const res = await fetch(`${API_URL}team-invitations/${invitation.id}/${answer}/`, {
        method: "POST",
        headers: authHeaders,
      });
      if (!res.ok) throw new Error();
      setInvitations((prev) => {
        const next = { ...prev };
        delete next[notification.team];
        return next;
      });
      markRead(notification);
      if (answer === "accept") onOpenTeam(notification.team);
    } catch {
      setError("Could not answer the invitation. Try again.");
    }
  };

  const handleOpen = (notification) => {
    markRead(notification);
    if (notification.feature_request)
      onOpenRequest(notification.feature_request);
    else if (notification.team) onOpenTeam(notification.team);
  };

  // ---------- Preferências (guardam-se logo ao mexer) ----------
  const togglePref = async (key) => {
    if (!prefs) return;
    const previous = prefs;
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    setPrefsError("");
    try {
      const res = await fetch(`${API_URL}notification-preferences/`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ [key]: next[key] }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setPrefs(previous);
      setPrefsError("Could not save your preferences. Please try again.");
    }
  };

  const prefNote =
    prefs && !prefs.email_enabled
      ? "Email is off — you will only see notifications here."
      : "Changes are saved automatically.";

  return (
    <div className="w-full">
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">Notifications</h1>
          <p className="text-sm text-slate-500" data-testid="unread-count">
            {unread} unread
          </p>
          <a
            href="#notifications-impediments"
            className="mt-2 inline-flex h-7 items-center rounded-full bg-[#e8ecfb] px-3 text-sm font-medium text-[#1f3ba8] hover:bg-[#dbe2f9]"
          >
            Impediments and channels →
          </a>
        </div>
        <Button
          type="button"
          variant="outline"
          className="border-slate-200 text-slate-700 bg-white"
          onClick={markAllRead}
          disabled={unread === 0}
        >
          <CheckCheck size={16} className="mr-2" /> Mark all as read
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={16} /> {error}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="bg-white"
            onClick={load}
          >
            <RefreshCw size={14} className="mr-1" /> Try again
          </Button>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Separadores */}
        <div
          className="flex gap-1 px-2 border-b border-slate-200"
          role="tablist"
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`px-4 py-3 text-sm font-medium border-b-2 -mb-px ${
                tab === t.id
                  ? "border-blue-600 text-blue-700"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Lista */}
        {loading ? (
          <p className="p-8 text-center text-sm text-slate-500">Loading...</p>
        ) : shown.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">
            You&rsquo;re all caught up &mdash; nothing in this view.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {shown.map((n) => (
              <li
                key={n.id}
                className={`flex items-start gap-3 px-5 py-4 ${n.is_read ? "bg-white" : "bg-blue-50/50"}`}
              >
                <span
                  aria-label={n.is_read ? "Read" : "Unread"}
                  className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                    n.is_read
                      ? "bg-transparent border border-slate-300"
                      : "bg-blue-600"
                  }`}
                />
                <div className="flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => handleOpen(n)}
                    className={`text-left text-sm text-slate-800 hover:text-blue-700 ${
                      n.is_read ? "" : "font-semibold"
                    }`}
                  >
                    {n.text}
                  </button>
                  {n.kind === "invite" && invitations[n.team] && (
                    <div className="mt-2 flex gap-2">
                      <Button type="button" size="sm" onClick={() => respondInvitation(n, "accept")}>
                        Accept
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => respondInvitation(n, "decline")}>
                        Decline
                      </Button>
                    </div>
                  )}
                  <div className="mt-1 flex items-center gap-3 text-xs text-slate-500">
                    <span>{timeAgo(n.created_at)}</span>
                    {n.feature_request && (
                      <button
                        type="button"
                        className="text-blue-600 hover:underline"
                        onClick={() => handleOpen(n)}
                      >
                        Open request detail &rarr;
                      </button>
                    )}
                    {!n.feature_request && n.team && (
                      <button
                        type="button"
                        className="text-blue-600 hover:underline"
                        onClick={() => handleOpen(n)}
                      >
                        Go to Team workspace &rarr;
                      </button>
                    )}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 bg-slate-100 rounded px-2 py-0.5">
                  {n.kind === "mention" && <AtSign size={12} />}
                  {n.kind === "comment" && <MessageSquare size={12} />}
                  {KIND_LABELS[n.kind] || n.kind}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Preferências */}
      <section className="mt-6 bg-white rounded-xl border border-slate-200 shadow-sm">
        <h2 className="px-5 py-4 font-semibold text-slate-900 border-b border-slate-100">
          Preferences
        </h2>
        {prefs ? (
          <div className="p-5 space-y-4">
            {PREFERENCES.map(({ key, label }) => (
              <div key={key} className="flex items-center justify-between">
                <span id={`pref-${key}`} className="text-sm text-slate-700">
                  {label}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs[key]}
                  aria-labelledby={`pref-${key}`}
                  onClick={() => togglePref(key)}
                  className={`relative h-6 w-11 rounded-full transition-colors ${
                    prefs[key] ? "bg-blue-600" : "bg-slate-300"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      prefs[key] ? "translate-x-5" : ""
                    }`}
                  />
                </button>
              </div>
            ))}
            <p className="text-xs text-slate-500" role="status">
              {prefsError || prefNote}
            </p>
          </div>
        ) : (
          <p className="p-5 text-sm text-slate-500">
            Preferences are not available right now.
          </p>
        )}
      </section>
    </div>
  );
}
