import React, { useState, useEffect, useRef } from 'react';
import { Upload, FileText, X, CheckCircle2, AlertCircle, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import VersionList from './VersionList';
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";
import { Label } from "./ui/label";
import { Badge } from "./ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";

const API_REQUESTS_URL = 'http://localhost:8000/api/requests/';
const DRAFT_STORAGE_KEY = 'roadly_feature_request_draft';

const INITIAL_FORM_STATE = {
  title: '',
  description: '',
  product_module: 'reports',
  category: 'feature',
  tags: '',
};

export default function FeatureRequestForm({
  initialData = null,
  onBack,
  onSuccess,
  onSelectRequest,
}) {
  const { token } = useAuth();
  const fileInputRef = useRef(null);
  const isEditing = Boolean(initialData);

  const [formData, setFormData] = useState(() => {
    if (initialData) {
      return {
        title: initialData.title || '',
        description: initialData.description || '',
        product_module: initialData.product_module || 'reports',
        category: initialData.category || 'feature',
        tags: initialData.tags || '',
      };
    }
    try {
      const savedDraft = localStorage.getItem(DRAFT_STORAGE_KEY);
      return savedDraft ? { ...INITIAL_FORM_STATE, ...JSON.parse(savedDraft) } : INITIAL_FORM_STATE;
    } catch {
      return INITIAL_FORM_STATE;
    }
  });

  const [attachment, setAttachment] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState(null);
  const [existingRequests, setExistingRequests] = useState([]);
  const [versions, setVersions] = useState([]);

  useEffect(() => {
    if (!token || !initialData?.id) return;
    fetch(`${API_REQUESTS_URL}${initialData.id}/versions/`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => setVersions(Array.isArray(data) ? data : []))
      .catch(() => setVersions([]));
  }, [token, initialData?.id]);

  useEffect(() => {
    if (isEditing) return;

    let isMounted = true;
    const loadExisting = async () => {
      try {
        const response = await fetch(API_REQUESTS_URL, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (response && response.ok) {
          const data = await response.json();
          if (isMounted && Array.isArray(data)) {
            setExistingRequests(data);
          }
        }
      } catch {
        // Ignora silenciosamente
      }
    };
    loadExisting();
    return () => {
      isMounted = false;
    };
  }, [token, isEditing]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const similarRequests = React.useMemo(() => {
    if (isEditing) return [];
    const query = formData.title.trim().toLowerCase();
    if (query.length < 2) return [];

    const words = query.split(/\s+/).filter((w) => w.length >= 2);
    if (words.length === 0) return [];

    return existingRequests
      .filter((req) => {
        const target = `${req.title} ${req.tags || ''}`.toLowerCase();
        return words.some((word) => target.includes(word));
      })
      .slice(0, 3);
  }, [formData.title, existingRequests, isEditing]);

  const handleChange = (e) => {
    const { id, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [id]: value,
    }));
  };

  const handleFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (file) setAttachment(file);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) setAttachment(file);
  };

  const removeAttachment = (e) => {
    e.stopPropagation();
    setAttachment(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSaveDraft = () => {
    if (!formData.title.trim() && !formData.description.trim() && !formData.tags.trim()) {
      setToast({
        type: 'error',
        title: 'Rascunho vazio',
        description: 'Escreve algo antes de guardar como rascunho.',
      });
      return;
    }

    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(formData));
    setToast({
      type: 'success',
      title: 'Rascunho guardado',
      description: 'Os teus dados foram guardados localmente no browser.',
    });
  };

  const handleSubmit = async () => {
    if (!formData.title.trim() || !formData.description.trim()) {
      setToast({
        type: 'error',
        title: 'Campos em falta',
        description: 'Preenche o título e a descrição antes de guardar.',
      });
      return;
    }

    setSubmitting(true);

    try {
      const payload = new FormData();
      payload.append('title', formData.title.trim());
      payload.append('description', formData.description.trim());
      payload.append('product_module', formData.product_module);
      payload.append('category', formData.category);
      payload.append('tags', formData.tags);

      if (attachment) {
        payload.append('attachment', attachment);
      }

      const url = isEditing ? `${API_REQUESTS_URL}${initialData.id}/` : API_REQUESTS_URL;
      const method = isEditing ? 'PATCH' : 'POST';

      const response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: payload,
      });

      if (response.ok) {
        const savedRequest = await response.json();

        if (!isEditing) {
          localStorage.removeItem(DRAFT_STORAGE_KEY);
          setExistingRequests((prev) => [savedRequest, ...prev]);
          setFormData(INITIAL_FORM_STATE);
          setAttachment(null);
          if (fileInputRef.current) fileInputRef.current.value = '';
        }

        if (onSuccess) onSuccess(savedRequest);
      } else {
        const errorData = await response.json();
        console.error('O Django rejeitou o pedido:', errorData);
        setToast({
          type: 'error',
          title: 'Erro ao guardar',
          description: 'Verifica os campos e tenta novamente.',
        });
      }
    } catch (error) {
      console.error('Erro de rede:', error);
      setToast({
        type: 'error',
        title: 'Erro de ligação',
        description: 'Não foi possível contactar o servidor Django.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* CABEÇALHO */}
      <div className="relative">
        <button
          type="button"
          onClick={onBack}
          className="text-sm text-slate-500 hover:text-slate-700 absolute -top-6 left-0 flex items-center gap-1"
        >
          {isEditing ? '← Back to request' : '← Feature requests'}
        </button>
        <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">
          {isEditing ? 'Edit feature request' : 'New feature request'}
        </h1>
        <p className="text-sm text-slate-500">
          {isEditing
            ? 'Update the details of your feature request.'
            : 'Describe the problem first, the solution can follow.'}
        </p>
      </div>

      {/* CARTÃO DE SIMILAR REQUESTS (APENAS NA CRIAÇÃO) */}
      {!isEditing && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-600" />
              <h3 className="text-sm font-semibold text-slate-900">Similar requests</h3>
            </div>
            <span className="text-xs text-slate-400">
              Check before you submit, a vote may be enough.
            </span>
          </div>

          {formData.title.trim().length < 2 ? (
            <p className="text-xs text-slate-500 mt-2">
              Start typing a title below to see related requests.
            </p>
          ) : similarRequests.length === 0 ? (
            <p className="text-xs text-emerald-700 mt-2">
              No similar requests found — looks like a brand new idea!
            </p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100 border border-slate-100 rounded-lg overflow-hidden">
              {similarRequests.map((req) => (
                <div
                  key={req.id}
                  onClick={() => onSelectRequest && onSelectRequest(req.id)}
                  className={`p-3 bg-slate-50/50 flex items-center justify-between gap-3 text-sm ${
                    onSelectRequest ? 'cursor-pointer hover:bg-blue-50/50' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">{req.title}</p>
                    {req.description && (
                      <p className="text-xs text-slate-500 truncate">{req.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge variant="secondary" className="text-xs capitalize">
                      {(req.status || 'new').replace('_', ' ')}
                    </Badge>
                    <span className="text-xs font-semibold text-slate-600 px-2 py-0.5 bg-white border border-slate-200 rounded">
                      ▲ {req.votes_count ?? 0}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* FORMULÁRIO */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
        <div className="p-6 space-y-6 flex-1">
          {/* Título */}
          <div className="space-y-2">
            <div className="flex justify-between">
              <Label htmlFor="title" className="text-slate-600 font-normal text-sm">Title</Label>
              <span className="text-xs text-slate-400">{formData.title.length} / 80</span>
            </div>
            <Input
              id="title"
              placeholder="Short, descriptive title"
              className="border-slate-200"
              value={formData.title}
              onChange={handleChange}
              maxLength={80}
            />
          </div>

          {/* Descrição */}
          <div className="space-y-2">
            <Label htmlFor="description" className="text-slate-600 font-normal text-sm">Description</Label>
            <Textarea
              id="description"
              placeholder="Describe your feature here..."
              className="min-h-[120px] border-slate-200 resize-y"
              value={formData.description}
              onChange={handleChange}
            />
          </div>

          {/* Produto e Categoria lado a lado */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="text-slate-600 font-normal text-sm">Product / module</Label>
              <Select
                value={formData.product_module}
                onValueChange={(value) => setFormData((prev) => ({ ...prev, product_module: value }))}
              >
                <SelectTrigger className="bg-white border-slate-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-white border border-slate-200 shadow-lg z-50">
                  <SelectItem value="auth">Authentication & Users</SelectItem>
                  <SelectItem value="dashboard">Dashboard & Core</SelectItem>
                  <SelectItem value="reports">Reports & Analytics</SelectItem>
                  <SelectItem value="settings">System Settings</SelectItem>
                  <SelectItem value="integrations">Integrations (API, Email, etc)</SelectItem>
                  <SelectItem value="other">Other Module</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className="text-slate-600 font-normal text-sm">Category</Label>
              <Select
                value={formData.category}
                onValueChange={(value) => setFormData((prev) => ({ ...prev, category: value }))}
              >
                <SelectTrigger className="bg-white border-slate-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-white border border-slate-200 shadow-lg z-50">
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
            </div>
          </div>

          {/* Tags */}
          <div className="space-y-2">
            <Label htmlFor="tags" className="text-slate-600 font-normal text-sm">Tags</Label>
            <Input
              id="tags"
              placeholder="Comma-separated tags (e.g. export, reports)"
              className="border-slate-200"
              value={formData.tags}
              onChange={handleChange}
            />
          </div>

          {/* Anexos */}
          <div className="space-y-2">
            <Label className="text-slate-600 font-normal text-sm">
              {isEditing ? 'Replace attachment (optional)' : 'Attachments (optional)'}
            </Label>
            {isEditing && initialData.attachment && !attachment && (
              <p className="text-xs text-slate-500">
                Current file:{' '}
                <a
                  href={initialData.attachment}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-600 hover:underline"
                >
                  {initialData.attachment.split('/').pop()}
                </a>
              </p>
            )}
            <input
              ref={fileInputRef}
              type="file"
              onChange={handleFileSelect}
              className="hidden"
              data-testid="attachment-input"
            />

            {!attachment ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                className="border-2 border-dashed border-slate-200 rounded-lg p-8 flex flex-col items-center justify-center gap-2 bg-slate-50/50 hover:bg-slate-50 hover:border-blue-300 transition-colors cursor-pointer"
              >
                <Upload className="w-5 h-5 text-slate-400" />
                <span className="text-sm text-slate-600 font-medium">
                  Click to upload or drag and drop
                </span>
                <span className="text-xs text-slate-400">
                  Screenshots, PDFs or documents
                </span>
              </div>
            ) : (
              <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50 flex items-center justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 bg-blue-50 text-blue-600 rounded-md">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="truncate">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {attachment.name}
                    </p>
                    <p className="text-xs text-slate-500">
                      {(attachment.size / 1024).toFixed(1)} KB
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={removeAttachment}
                  className="p-1.5 text-slate-400 hover:text-red-600 rounded-md"
                  title="Remove file"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Rodapé do Formulário */}
        <div className="border-t border-slate-100 p-6 bg-slate-50/50 flex justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={onBack}
            className="border-slate-200 text-slate-700 bg-white"
          >
            Cancel
          </Button>
          {!isEditing && (
            <Button
              type="button"
              variant="outline"
              onClick={handleSaveDraft}
              className="border-slate-200 text-slate-700 bg-white"
            >
              Save draft
            </Button>
          )}
          <Button
            type="button"
            disabled={submitting}
            className="bg-blue-600 hover:bg-blue-700 text-white"
            onClick={handleSubmit}
          >
            {submitting
              ? isEditing
                ? 'Saving...'
                : 'Submitting...'
              : isEditing
              ? 'Save changes'
              : 'Submit request'}
          </Button>
        </div>
      </div>

      {/* TOAST */}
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

      {isEditing && (
        <section className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-semibold text-slate-900">Version history</h2>
          <VersionList versions={versions} />
          <p className="text-xs text-slate-500">Saving keeps the previous versions.</p>
        </section>
      )}
    </div>
  );
}