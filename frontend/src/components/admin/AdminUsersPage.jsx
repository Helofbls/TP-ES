import React, { useState, useEffect, useCallback } from 'react';
import { Search, UserPlus, CheckCircle2, AlertCircle, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Badge } from '../ui/badge';
import { Switch } from '../ui/switch';
import { Card, CardContent } from '../ui/card';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import { Avatar, AvatarFallback } from '../ui/avatar';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';

const API_USERS_URL = 'http://localhost:8000/api/users/';

const ROLE_LABELS = {
  customer: 'Customer',
  developer: 'Developer',
  product_owner: 'Product Owner',
  scrum_master: 'Scrum Master',
  administrator: 'Administrator',
};

export default function AdminUsersPage() {
  const { token, user: currentUser } = useAuth();

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filtros da tabela[cite: 3]
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('any');
  const [statusFilter, setStatusFilter] = useState('any');

  // Secção "Invite user"[cite: 3]
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('developer');

  // Notificação Toast (sucesso / erro)
  const [toast, setToast] = useState(null);

  // P22: janela "Edit permissions"
  const [editing, setEditing] = useState(null); // { user, role, is_active }

  const savePermissions = () => {
    const { user: target, role, is_active } = editing;
    const updates = {};
    if (!target.is_staff && role !== target.role) updates.role = role;
    if (is_active !== target.is_active) updates.is_active = is_active;
    setEditing(null);
    if (Object.keys(updates).length) handleUpdateUser(target, updates);
  };

  const showToast = (type, title, description) => {
    setToast({ type, title, description });
  };

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(API_USERS_URL, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (!response.ok) {
        throw new Error('Não foi possível carregar a lista de utilizadores.');
      }
      const data = await response.json();
      setUsers(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  // Atualiza Role ou Status (is_active) automaticamente via PATCH no Django
  const handleUpdateUser = async (targetUser, updates) => {
    if (targetUser.id === currentUser?.id && updates.is_active === false) {
      showToast(
        'error',
        'Ação não permitida',
        'Não podes desativar a tua própria conta de administrador.'
      );
      return;
    }

    try {
      const response = await fetch(`${API_USERS_URL}${targetUser.id}/`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(updates),
      });

      if (!response.ok) {
        throw new Error('O servidor rejeitou a alteração.');
      }

      const updatedUser = await response.json();
      setUsers((prev) =>
        prev.map((u) => (u.id === targetUser.id ? updatedUser : u))
      );

      if (updates.role) {
        showToast(
          'success',
          'Papel atualizado',
          `${targetUser.full_name} agora tem o papel de ${ROLE_LABELS[updates.role] || updates.role}.`
        );
      } else if (typeof updates.is_active === 'boolean') {
        showToast(
          'success',
          updates.is_active ? 'Conta ativada' : 'Conta desativada',
          `O acesso de ${targetUser.full_name} foi ${updates.is_active ? 'ativado' : 'revogado'}.`
        );
      }
    } catch (err) {
      showToast(
        'error',
        'Erro ao atualizar',
        `Não foi possível alterar os dados de ${targetUser.full_name}.`
      );
    }
  };

  const handleSendInvite = (e) => {
    e.preventDefault();
    if (!inviteEmail) return;
    showToast(
      'success',
      'Convite enviado',
      `Convite enviado para ${inviteEmail} (${ROLE_LABELS[inviteRole]}).`
    );
    setInviteEmail('');
  };

  const getInitials = (name) => {
    if (!name) return 'U';
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('');
  };

  const filteredUsers = users.filter((u) => {
    const matchesSearch =
      u.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.email.toLowerCase().includes(searchQuery.toLowerCase());
    const effectiveRole = u.is_staff ? 'administrator' : u.role;
    const matchesRole = roleFilter === 'any' || effectiveRole === roleFilter;
    const matchesStatus =
      statusFilter === 'any' ||
      (statusFilter === 'active' && u.is_active) ||
      (statusFilter === 'inactive' && !u.is_active);

    return matchesSearch && matchesRole && matchesStatus;
  });

  return (
    <div className="relative space-y-6">
      {/* Cabeçalho[cite: 3] */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">Administration</h1>
           
          </div>
          <p className="text-sm text-slate-500">Users, roles and access.</p>
        </div>

        <Button
          onClick={() => document.getElementById('invite-email')?.focus()}
          className="bg-[#1D4ED8] hover:bg-blue-700 text-white"
        >
          <UserPlus className="w-4 h-4 mr-2" />
          Invite user
        </Button>
      </div>

      {/* Separadores[cite: 3] */}
      <Tabs defaultValue="users" className="w-full">
        <TabsList className="bg-transparent border-b border-slate-200 rounded-none w-full justify-start h-auto p-0 gap-6">
          <TabsTrigger
            value="users"
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-[#1D4ED8] data-[state=active]:text-[#1D4ED8] data-[state=active]:bg-transparent data-[state=active]:shadow-none pb-2.5 px-1 font-medium"
          >
            Users & permissions
          </TabsTrigger>
          <TabsTrigger
            value="workspaces"
            onClick={() => {
              window.location.hash = 'workspaces'; // P23
            }}
            className="rounded-none pb-2.5 px-1 font-medium text-slate-500"
          >
            Workspaces
          </TabsTrigger>
          <TabsTrigger
            value="audit"
            disabled
            className="rounded-none pb-2.5 px-1 text-slate-400"
          >
            Audit log
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {/* Cartão de Convite Rápido[cite: 3] */}
      <Card className="border-slate-200 shadow-sm bg-white">
        <CardContent className="p-5">
          <form onSubmit={handleSendInvite} className="flex flex-col md:flex-row items-end gap-4">
            <div className="flex-1 w-full space-y-1.5">
              <Label htmlFor="invite-email" className="text-xs font-semibold text-slate-700">
                Email
              </Label>
              <Input
                id="invite-email"
                type="email"
                placeholder="name@company.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="bg-white"
              />
            </div>

            <div className="w-full md:w-56 space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Role</Label>
              <Select value={inviteRole} onValueChange={setInviteRole}>
                <SelectTrigger className="bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-white border border-slate-200 shadow-lg z-50">
                  <SelectItem value="administrator">Administrator</SelectItem>
                  <SelectItem value="customer">Customer</SelectItem>
                  <SelectItem value="developer">Developer</SelectItem>
                  <SelectItem value="product_owner">Product Owner</SelectItem>
                  <SelectItem value="scrum_master">Scrum Master</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Button type="submit" className="bg-[#1D4ED8] hover:bg-blue-700 text-white w-full md:w-auto">
              Send invite
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Barra de Pesquisa e Filtros[cite: 3] */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <Input
            type="search"
            placeholder="Search by name or email"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 bg-white"
          />
        </div>

        <Select value={roleFilter} onValueChange={setRoleFilter}>
          <SelectTrigger className="w-full sm:w-44 bg-white">
            <SelectValue placeholder="Role: any" />
          </SelectTrigger>
          <SelectContent className="bg-white border border-slate-200 shadow-lg z-50">
            <SelectItem value="any">Role: any</SelectItem>
            <SelectItem value="administrator">Administrator</SelectItem>
            <SelectItem value="customer">Customer</SelectItem>
            <SelectItem value="developer">Developer</SelectItem>
            <SelectItem value="product_owner">Product Owner</SelectItem>
            <SelectItem value="scrum_master">Scrum Master</SelectItem>
          </SelectContent>
        </Select>

        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-44 bg-white">
            <SelectValue placeholder="Status: any" />
          </SelectTrigger>
          <SelectContent className="bg-white border border-slate-200 shadow-lg z-50">
            <SelectItem value="any">Status: any</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="inactive">Inactive</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Tabela de Utilizadores (sem coluna Actions redundante)[cite: 3] */}
      <Card className="border-slate-200 shadow-sm bg-white overflow-hidden">
        {error ? (
          <div className="p-6 text-sm text-destructive">{error}</div>
        ) : loading ? (
          <div className="p-6 text-sm text-slate-500">A carregar utilizadores...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500 bg-slate-50/50">
                  <th className="py-3.5 px-5">User</th>
                  <th className="py-3.5 px-4">Role</th>
                  <th className="py-3.5 px-5">Status</th>
                  <th className="py-3.5 px-5"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredUsers.map((u) => {
                  const isAdminAccount = Boolean(u.is_staff);
                  const selectorValue = isAdminAccount ? 'administrator' : u.role;

                  return (
                    <tr key={u.id} className="hover:bg-slate-50/80 transition-colors">
                      {/* Avatar + Nome + Email[cite: 3] */}
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-3">
                          <Avatar className="h-9 w-9">
                            <AvatarFallback
                              className={`text-xs font-semibold text-white ${
                                u.is_active ? 'bg-[#1D4ED8]' : 'bg-slate-400'
                              }`}
                            >
                              {getInitials(u.full_name)}
                            </AvatarFallback>
                          </Avatar>
                          <div>
                            <div className="font-semibold text-slate-900 flex items-center gap-2">
                              {u.full_name}
                              {isAdminAccount && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] py-0 px-1.5 border-blue-200 text-blue-700"
                                >
                                  Admin
                                </Badge>
                              )}
                            </div>
                            <div className="text-xs text-slate-500">{u.email}</div>
                          </div>
                        </div>
                      </td>

                      {/* Seletor de Papel (mostra Administrator nas contas de admin)[cite: 3] */}
                      <td className="py-3.5 px-4">
                        <Select
                          value={selectorValue}
                          disabled={isAdminAccount}
                          onValueChange={(newRole) => handleUpdateUser(u, { role: newRole })}
                        >
                          <SelectTrigger className="w-48 h-9 bg-white">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="bg-white border border-slate-200 shadow-lg z-50">
                            {isAdminAccount ? (
                              <SelectItem value="administrator">Administrator</SelectItem>
                            ) : (
                              <>
                                <SelectItem value="customer">Customer</SelectItem>
                                <SelectItem value="developer">Developer</SelectItem>
                                <SelectItem value="product_owner">Product Owner</SelectItem>
                                <SelectItem value="scrum_master">Scrum Master</SelectItem>
                              </>
                            )}
                          </SelectContent>
                        </Select>
                      </td>

                      {/* Interruptor Active / Inactive com contraste corrigido[cite: 3, 4] */}
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-2.5">
                          <Switch
                            checked={u.is_active}
                            onCheckedChange={(checked) =>
                              handleUpdateUser(u, { is_active: checked })
                            }
                            aria-label={`Toggle active status for ${u.full_name}`}
                            className="data-[state=checked]:bg-[#1D4ED8] data-[state=unchecked]:bg-slate-300"
                          />
                          <span
                            className={`text-xs font-medium ${
                              u.is_active ? 'text-slate-700' : 'text-slate-400'
                            }`}
                          >
                            {u.is_active ? 'Active' : 'Inactive'}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => setEditing({ user: u, role: u.role, is_active: u.is_active })}
                          className="text-sm font-medium text-blue-700 hover:underline"
                        >
                          Edit permissions
                        </button>
                      </td>
                    </tr>
                  );
                })}

                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-sm text-slate-500">
                      Nenhum utilizador encontrado com estes filtros.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Rodapé da Tabela[cite: 3] */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/50 flex items-center justify-between text-xs text-slate-500">
          <span>
            Showing {filteredUsers.length} of {users.length}
          </span>
        </div>
      </Card>

      {editing && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Edit permissions · ${editing.user.full_name}`}
            className="w-full max-w-sm rounded-xl bg-white p-5 space-y-4 shadow-lg"
          >
            <h2 className="text-base font-semibold text-slate-900">
              Edit permissions · {editing.user.full_name}
            </h2>
            <label className="block text-sm text-slate-700">
              Role
              <select
                value={editing.user.is_staff ? 'administrator' : editing.role}
                disabled={editing.user.is_staff}
                onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                className="mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-2"
              >
                {editing.user.is_staff && <option value="administrator">Administrator</option>}
                <option value="customer">Customer</option>
                <option value="developer">Developer</option>
                <option value="product_owner">Product Owner</option>
                <option value="scrum_master">Scrum Master</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={editing.is_active}
                disabled={editing.user.id === currentUser?.id}
                onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })}
              />
              Active account
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="button" onClick={savePermissions} className="bg-[#1D4ED8] hover:bg-blue-700 text-white">
                Save
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Flutuante de Confirmação / Erro */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-6 right-6 z-50 flex items-start gap-3 w-80 p-4 rounded-xl border shadow-lg bg-white transition-all ${
            toast.type === 'success' ? 'border-emerald-200' : 'border-red-200'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 text-xs">
            <p className="font-semibold text-slate-900">{toast.title}</p>
            <p className="text-slate-500 mt-0.5">{toast.description}</p>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}