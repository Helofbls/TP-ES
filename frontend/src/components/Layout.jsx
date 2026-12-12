import React from 'react';
import {
  Search, Bell, MessageSquare, List, Users,
  Settings, CheckSquare, BellRing, LayoutGrid, FileText,
  AlignLeft, TrendingUp, GitBranch, LogOut
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Input } from "components/ui/input";
import { Button } from "components/ui/button";
import { Avatar, AvatarFallback } from "components/ui/avatar";

const ROLE_LABELS = {
  customer: 'Customer',
  developer: 'Developer',
  product_owner: 'Product Owner',
  scrum_master: 'Scrum Master',
};

export default function Layout({ children, activePage = 'requests', onNavigate = () => {} })  {
  const { user, logout } = useAuth();

  // Gera as iniciais a partir do nome completo (ex: "Maria Santos" -> "MS")
  const getInitials = (name) => {
    if (!name) return 'U';
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('');
  };

  const initials = getInitials(user?.full_name);
  const roleLabel = user?.is_admin
    ? 'Administrator'
    : ROLE_LABELS[user?.role] || user?.role;

  return (
    <div className="flex h-screen bg-slate-50 overflow-hidden font-sans">
      {/* ================= SIDEBAR ================= */}
      <aside className="w-64 bg-white border-r border-slate-200 flex flex-col">
        {/* Logotipo */}
        <div className="h-16 flex items-center px-6 border-b border-slate-200">
          <div className="bg-blue-600 text-white p-1.5 rounded-md mr-3 flex items-center justify-center">
            <TrendingUp size={18} strokeWidth={2.5} />
          </div>
          <span className="font-bold text-xl text-slate-900">Roadly</span>
        </div>

        {/* Links de Navegação */}
        <nav className="flex-1 overflow-y-auto py-4">
          <ul className="space-y-1 px-3">

            <li>
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md ${
                  activePage === 'dashboard'
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <LayoutGrid size={18} /> Dashboard
              </button>
            </li>
            <li>
             <button
                type="button"
                onClick={() => onNavigate('requests')}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md ${
                  activePage === 'requests'
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <MessageSquare size={18} /> Feature Requests
              </button>
            </li>
            <li>
              <a href="#" className="flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md text-slate-600 hover:bg-slate-100">
                <AlignLeft size={18} /> Prioritization
              </a>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate('backlog')}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md ${
                  activePage === 'backlog'
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <List size={18} /> Backlog
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate('roadmap')}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md ${
                  activePage === 'roadmap'
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <GitBranch size={18} /> Roadmap
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate('stories')}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md ${
                  activePage === 'stories'
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <FileText size={18} /> User Stories
              </button>
            </li>
            <li>
                <button
                type="button"
                onClick={() => onNavigate('team')}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md ${
                  activePage === 'team'
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Users size={18} /> Team workspace
              </button>
            </li>
            <li>
              <a href="#" className="flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md text-slate-600 hover:bg-slate-100">
                <BellRing size={18} /> Notifications
              </a>
            </li>
          <li>
              <button
                type="button"
                onClick={() => onNavigate('my-work')}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md ${
                  activePage === 'my-work'
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <CheckSquare size={18} /> My Work
              </button>
            </li>
            {user?.is_admin && (
              <li>
               <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-md ${
                    activePage === 'admin'
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Settings size={18} /> Administration
                </button>
              </li>
            )}
          </ul>
        </nav>

        {/* Perfil e Log out */}
        <div className="border-t border-slate-200 p-4">
          <div className="flex items-center gap-3 mb-4 px-2">
            <Avatar className="h-10 w-10 border border-slate-200">
              <AvatarFallback className="bg-blue-600 text-white font-semibold">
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
      <div className="flex-1 flex flex-col">
        {/* TOPBAR */}
        <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-6">
          <div className="w-96 relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              type="search"
              placeholder="Search requests, stories, releases..."
              className="pl-9 bg-slate-50 border-slate-200 focus-visible:ring-blue-600"
            />
          </div>

          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" className="text-slate-500 relative rounded-full">
              <Bell size={20} />
              <span className="absolute top-2 right-2 h-2 w-2 bg-blue-600 rounded-full border-2 border-white"></span>
            </Button>

            <Avatar className="h-9 w-9 border border-slate-200 cursor-pointer">
              <AvatarFallback className="bg-blue-700 text-white text-xs font-semibold">
                {initials}
              </AvatarFallback>
            </Avatar>
          </div>
        </header>

        {/* MIOLO DA PÁGINA */}
        <main className="flex-1 overflow-auto p-8">
          {children}
        </main>
      </div>
    </div>
  );
}