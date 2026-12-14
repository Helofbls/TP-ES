import React, { useEffect, useState } from 'react';
import {
  Search, Bell, MessageSquare, Layers, Users, Shield, SquareCheckBig,
  LayoutGrid, FileText, AlignLeft, TrendingUp, ChartNoAxesGantt, LogOut, Plus
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Input } from "components/ui/input";
import { Button } from "components/ui/button";
import { Avatar, AvatarFallback } from "components/ui/avatar";

const API_URL = "http://localhost:8000/api/";

const ROLE_LABELS = {
  customer: "Customer",
  developer: "Developer",
  product_owner: "Product Owner",
  scrum_master: "Scrum Master",
};

// Itens do menu. Os que não têm "page" ainda não têm página feita.
const NAV_ITEMS = [
  { label: 'Dashboard', icon: LayoutGrid, page: 'dashboard' },
  { label: 'Feature Requests', icon: MessageSquare, page: 'requests' },
  { label: 'Prioritization', icon: AlignLeft, page: 'prioritization' },
  { label: 'Backlog', icon: Layers, page: 'backlog' },
  { label: 'Roadmap', icon: ChartNoAxesGantt, page: 'roadmap' },
  { label: 'User Stories', icon: FileText, page: 'stories' },
  { label: 'Team workspace', icon: Users, page: 'team' },
  { label: 'Notifications', icon: Bell, page: 'notifications' },
  { label: 'My Work', icon: SquareCheckBig, page:'my-work' },
  { label: 'Administration', icon: Shield, page: 'admin', adminOnly: true },
];

export default function Layout({ children, activePage = 'requests', onNavigate = () => {}, onNewRequest = () => {} }) {
  const { user, token, logout } = useAuth();
  const [unread, setUnread] = useState(0);

  // Contador de notificações por ler (sino e menu lateral)
  useEffect(() => {
    if (!token) return undefined;
    let cancelled = false;

    const loadUnread = async () => {
      try {
        const res = await fetch(`${API_URL}notifications/unread-count/`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setUnread(data.count);
      } catch {
        // sem ligação: mantém o último valor
      }
    };

    loadUnread();
    const timer = setInterval(loadUnread, 60000);
    window.addEventListener("notifications-changed", loadUnread);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("notifications-changed", loadUnread);
    };
  }, [token, activePage]);

  // Gera as iniciais a partir do nome completo (ex: "Maria Santos" -> "MS")
  const getInitials = (name) => {
    if (!name) return "U";
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join("");
  };

  const initials = getInitials(user?.full_name);
  const roleLabel = user?.is_admin
    ? "Administrator"
    : ROLE_LABELS[user?.role] || user?.role;
  const unreadLabel = unread > 99 ? "99+" : String(unread);

  return (
    <div className="flex h-screen bg-[#f6f6f3] overflow-hidden font-plex">
      {/* ================= SIDEBAR ================= */}
      <aside className="w-[232px] shrink-0 bg-white border-r border-[#e9e9e4] flex flex-col">
        {/* Logotipo */}
        <div className="h-[72px] shrink-0 flex items-center px-[22px]">
          <div className="bg-[#2b4fd6] text-white h-7 w-7 rounded-md mr-3 flex items-center justify-center">
            <TrendingUp size={18} strokeWidth={2.5} />
          </div>
          <span className="font-bold text-base text-[#17181c]">Roadly</span>
        </div>

        {/* Links de Navegação */}
        <nav className="flex-1 overflow-y-auto">
          <ul className="space-y-0.5 px-3">
            {NAV_ITEMS.filter((item) => !item.adminOnly || user?.is_admin).map(({ label, icon: Icon, page }) => {
              // O ecrã "releases" abre-se a partir do Roadmap, que continua destacado
              const isActive = activePage === page || (page === 'roadmap' && activePage === 'releases');
              return (
                <li key={label}>
                  <button
                    type="button"
                    onClick={page ? () => onNavigate(page) : undefined}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full h-11 flex items-center gap-3 px-3 text-sm rounded-lg ${
                      isActive
                        ? 'bg-[#e8ecfb] font-semibold text-[#1d2f8f]'
                        : 'font-medium text-[#3f4147] hover:bg-slate-100'
                    }`}
                  >
                    <Icon size={16} /> {label}
                    {page === 'notifications' && unread > 0 && (
                      <span className="ml-auto rounded-full bg-[#2b4fd6] px-2 py-0.5 text-xs font-semibold text-white">
                        {unreadLabel}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Perfil e Log out */}
        <div className="border-t border-[#e9e9e4] mx-3 py-3">
          <div className="flex items-center gap-3 mb-3 px-2">
            <Avatar className="h-10 w-10 border border-slate-200">
              <AvatarFallback className="bg-[#2b4fd6] text-white font-semibold">
                {initials}
              </AvatarFallback>
            </Avatar>
            <div className="flex flex-col overflow-hidden">
              <span className="text-sm font-semibold text-slate-900 truncate">
                {user?.full_name}
              </span>
              <span className="text-xs text-slate-500">{roleLabel}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            className="flex items-center gap-3 px-2 py-2 w-full text-sm font-medium rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <LogOut size={18} /> Log out
          </button>
        </div>
      </aside>

      {/* ================= ÁREA DIREITA (Topbar + Conteúdo) ================= */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* TOPBAR */}
        <header className="h-[68px] shrink-0 bg-white border-b border-[#e9e9e4] flex items-center justify-between gap-4 px-8">
          <div className="w-full max-w-[440px] relative">
            <Search className="absolute left-3 top-3.5 h-4 w-4 text-slate-500" />
            <Input
              type="search"
              placeholder="Search requests, stories, releases..."
              className="h-11 w-full rounded-lg pl-9 text-sm bg-[#f3f3ef] border-[#e2e2dc] focus-visible:ring-[#2b4fd6]"
            />
          </div>

          <div className="flex items-center gap-3">
            <Button
              onClick={onNewRequest}
              className="h-11 rounded-lg bg-[#2b4fd6] px-5 text-sm font-semibold text-white hover:bg-[#2341b8]"
            >
              <Plus size={16} className="mr-2" /> New request
            </Button>

            <Button
              variant="ghost"
              size="icon"
              aria-label={`Notifications${unread > 0 ? `, ${unread} unread` : ""}`}
              className="relative h-11 w-11 rounded-lg border border-[#e2e2dc] text-[#3f4147]"
              onClick={() => onNavigate("notifications")}
            >
              <Bell size={18} />
              {unread > 0 && (
                <span className="absolute top-2 right-2 h-2 w-2 bg-[#2b4fd6] rounded-full border-2 border-white"></span>
              )}
            </Button>

            <Avatar className="h-9 w-9 cursor-pointer">
              <AvatarFallback className="bg-[#2b4fd6] text-white text-xs font-semibold">
                {initials}
              </AvatarFallback>
            </Avatar>
          </div>
        </header>

        {/* MIOLO DA PÁGINA */}
        <main className="flex-1 overflow-auto p-8">{children}</main>
      </div>
    </div>
  );
}