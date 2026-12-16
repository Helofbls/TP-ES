import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, CalendarDays, Flag } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { Label } from '../ui/label';

const API_URL = 'http://localhost:8000/api/';

// Data de hoje no fuso local, no formato AAAA-MM-DD (o mesmo do <input type="date">)
const todayISO = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const isWeekend = (iso) => {
  if (!iso) return false;
  const [y, m, d] = iso.split('-').map(Number);
  const day = new Date(y, m - 1, d).getDay();
  return day === 0 || day === 6;
};

const formatDate = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

// Transforma um erro do Django REST ({campo: ["msg"]}) em {campo: "msg"}
const parseApiErrors = (data) => {
  const out = {};
  if (data && typeof data === 'object') {
    Object.entries(data).forEach(([key, value]) => {
      out[key] = Array.isArray(value) ? value[0] : String(value);
    });
  }
  return out;
};

// Só estes pedidos podem entrar numa release ou milestone (a mesma regra do backend)
const ROADMAP_STATUSES = ['approved', 'planned', 'in_progress', 'completed'];

// Erros que não têm campo próprio no formulário (ex.: pedidos já usados noutra release)
const extraError = (errors) => errors.feature_ids || errors.features || errors.non_field_errors || errors.detail;

const FieldError = ({ children }) =>
  children ? <p className="text-xs text-red-600 mt-1">{children}</p> : null;

const Banner = ({ type = 'error', children }) => (
  <div
    role={type === 'error' ? 'alert' : 'status'}
    className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
      type === 'error'
        ? 'bg-red-50 border-red-200 text-red-700'
        : 'bg-emerald-50 border-emerald-200 text-emerald-700'
    }`}
  >
    {type === 'error' ? (
      <AlertCircle size={16} className="mt-0.5 shrink-0" />
    ) : (
      <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
    )}
    <div>{children}</div>
  </div>
);

function FeaturePicker({ features, selected, onToggle, label }) {
  return (
    <div>
      <Label className="text-slate-700">{label}</Label>
      <div className="mt-2 max-h-44 overflow-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
        {features.length === 0 ? (
          <p className="p-3 text-sm text-slate-500">No feature requests available yet.</p>
        ) : (
          features.map((f) => (
            <label
              key={f.id}
              className="flex items-center gap-3 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={selected.includes(f.id)}
                onChange={() => onToggle(f.id)}
                className="h-4 w-4 accent-blue-600"
              />
              <span className="truncate">{f.title}</span>
            </label>
          ))
        )}
      </div>
      <p className="text-xs text-slate-500 mt-1">{selected.length} selected</p>
    </div>
  );
}

export default function ReleaseForms({ onBack = () => {} }) {
  const { token } = useAuth();
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  const [features, setFeatures] = useState([]);
  const [message, setMessage] = useState('');

  // ---------- Release ----------
  const emptyRelease = { name: '', version: '', planned_date: '', description: '' };
  const [release, setRelease] = useState(emptyRelease);
  const [releaseFeatures, setReleaseFeatures] = useState([]);
  const [releaseErrors, setReleaseErrors] = useState({});
  const [releaseBanner, setReleaseBanner] = useState('');
  const [savingRelease, setSavingRelease] = useState(false);

  // ---------- Milestone ----------
  const emptyMilestone = { title: '', target_date: '', description: '' };
  const [milestone, setMilestone] = useState(emptyMilestone);
  const [milestoneFeatures, setMilestoneFeatures] = useState([]);
  const [milestoneErrors, setMilestoneErrors] = useState({});
  const [milestoneBanner, setMilestoneBanner] = useState('');
  const [weekendPrompt, setWeekendPrompt] = useState(false);
  const [savingMilestone, setSavingMilestone] = useState(false);

  useEffect(() => {
    const loadFeatures = async () => {
      try {
        const res = await fetch(`${API_URL}requests/`, { headers: authHeaders });
        if (!res.ok) return;
        const data = await res.json();
        const list = Array.isArray(data) ? data : data.results || [];
        setFeatures(list.filter((f) => ROADMAP_STATUSES.includes(f.status)));
      } catch {
        setFeatures([]);
      }
    };
    loadFeatures();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const toggle = (setter) => (id) =>
    setter((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  // ---------- Guardar release ----------
  const handleSaveRelease = async () => {
    const errors = {};
    if (!release.name.trim()) errors.name = 'Required';
    if (!release.version.trim()) errors.version = 'Required';
    if (!release.planned_date) errors.planned_date = 'Required';
    else if (release.planned_date < todayISO()) {
      errors.planned_date = 'The release date cannot be earlier than today.';
    }

    setMessage('');
    setReleaseErrors(errors);
    if (Object.keys(errors).length > 0) {
      setReleaseBanner(
        errors.planned_date && errors.planned_date !== 'Required'
          ? 'Saving is blocked.'
          : 'Please fill in all required fields.'
      );
      return;
    }
    setReleaseBanner('');
    setSavingRelease(true);

    try {
      const res = await fetch(`${API_URL}releases/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          name: release.name.trim(),
          version: release.version.trim(),
          planned_date: release.planned_date,
          description: release.description.trim(),
          features: releaseFeatures,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const apiErrors = parseApiErrors(data);
        setReleaseErrors(apiErrors);
        setReleaseBanner(
          res.status === 403
            ? 'Only Product Owners, Scrum Masters and admins can create releases.'
            : extraError(apiErrors) || 'Saving is blocked.'
        );
        return;
      }
      setMessage(`Release "${data.name}" (${data.version}) created for ${formatDate(data.planned_date)}.`);
      setRelease(emptyRelease);
      setReleaseFeatures([]);
    } catch {
      setReleaseBanner('Could not reach the server. Please check your connection.');
    } finally {
      setSavingRelease(false);
    }
  };

  // ---------- Guardar milestone ----------
  const saveMilestone = async () => {
    setSavingMilestone(true);
    try {
      const res = await fetch(`${API_URL}milestones/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          title: milestone.title.trim(),
          target_date: milestone.target_date,
          description: milestone.description.trim(),
          features: milestoneFeatures,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const apiErrors = parseApiErrors(data);
        setMilestoneErrors(apiErrors);
        setMilestoneBanner(
          res.status === 403
            ? 'Only Product Owners, Scrum Masters and admins can create milestones.'
            : extraError(apiErrors) || 'Saving is blocked.'
        );
        return;
      }
      setMessage(`Milestone "${data.title}" added for ${formatDate(data.target_date)}.`);
      setMilestone(emptyMilestone);
      setMilestoneFeatures([]);
      setMilestoneBanner('');
    } catch {
      setMilestoneBanner('Could not reach the server. Please check your connection.');
    } finally {
      setSavingMilestone(false);
    }
  };

  const handleSaveMilestone = () => {
    const errors = {};
    if (!milestone.title.trim()) errors.title = 'Required';
    if (!milestone.target_date) errors.target_date = 'Required';

    setMessage('');
    setMilestoneErrors(errors);
    setWeekendPrompt(false);
    if (Object.keys(errors).length > 0) {
      setMilestoneBanner('Please fill in all required fields.');
      return;
    }
    setMilestoneBanner('');

    if (isWeekend(milestone.target_date)) {
      setWeekendPrompt(true);
      return;
    }
    saveMilestone();
  };

  const keepWeekendDate = () => {
    setWeekendPrompt(false);
    saveMilestone();
  };

  const changeWeekendDate = () => {
    setWeekendPrompt(false);
    setMilestone((m) => ({ ...m, target_date: '' }));
  };

  const inputClass = (hasError) => (hasError ? 'border-red-400' : 'border-slate-200');

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onBack}
        className="absolute -top-6 left-0 inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft size={16} /> Back to roadmap
      </button>

      <div className="mb-6">
        <h1 className="text-[26px] font-semibold leading-8 text-[#17181c]">Plan releases &amp; milestones</h1>
        <p className="text-sm text-slate-500">
          Create a release with its features, or add a milestone that depends on epics or features.
        </p>
      </div>

      {message && (
        <div className="mb-6">
          <Banner type="success">{message}</Banner>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* ============ NEW RELEASE ============ */}
        <section className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2">
            <Flag size={18} className="text-blue-600" />
            <h2 className="font-semibold text-slate-900">New release</h2>
          </div>

          <div className="p-6 space-y-4">
            {releaseBanner && <Banner>{releaseBanner}</Banner>}

            <div>
              <Label htmlFor="release-name" className="text-slate-700">Name *</Label>
              <Input
                id="release-name"
                value={release.name}
                onChange={(e) => setRelease({ ...release, name: e.target.value })}
                className={inputClass(releaseErrors.name)}
                maxLength={120}
              />
              <FieldError>{releaseErrors.name}</FieldError>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="release-version" className="text-slate-700">Version *</Label>
                <Input
                  id="release-version"
                  value={release.version}
                  onChange={(e) => setRelease({ ...release, version: e.target.value })}
                  placeholder="e.g. 1.2.0"
                  className={inputClass(releaseErrors.version)}
                  maxLength={30}
                />
                <FieldError>{releaseErrors.version}</FieldError>
              </div>
              <div>
                <Label htmlFor="release-date" className="text-slate-700">Planned date *</Label>
                <Input
                  id="release-date"
                  type="date"
                  value={release.planned_date}
                  onChange={(e) => setRelease({ ...release, planned_date: e.target.value })}
                  className={inputClass(releaseErrors.planned_date)}
                />
                <FieldError>{releaseErrors.planned_date}</FieldError>
              </div>
            </div>

            <div>
              <Label htmlFor="release-description" className="text-slate-700">Description</Label>
              <Textarea
                id="release-description"
                value={release.description}
                onChange={(e) => setRelease({ ...release, description: e.target.value })}
                className="min-h-[90px] border-slate-200 resize-y"
              />
            </div>

            <FeaturePicker
              label="Features included"
              features={features}
              selected={releaseFeatures}
              onToggle={toggle(setReleaseFeatures)}
            />
          </div>

          <div className="border-t border-slate-100 p-4 bg-slate-50/50 flex justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              className="border-slate-200 text-slate-700 bg-white"
              onClick={() => {
                setRelease(emptyRelease);
                setReleaseFeatures([]);
                setReleaseErrors({});
                setReleaseBanner('');
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-blue-600 hover:bg-blue-700 text-white"
              onClick={handleSaveRelease}
              disabled={savingRelease}
            >
              {savingRelease ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </section>

        {/* ============ ADD MILESTONE ============ */}
        <section className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2">
            <CalendarDays size={18} className="text-blue-600" />
            <h2 className="font-semibold text-slate-900">Add milestone</h2>
          </div>

          <div className="p-6 space-y-4">
            {milestoneBanner && <Banner>{milestoneBanner}</Banner>}

            {weekendPrompt && (
              <div
                role="alert"
                className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-800"
              >
                <p className="font-medium">Selected date is a weekend.</p>
                <p>Do you want to keep it?</p>
                <div className="flex gap-2 mt-2">
                  <Button type="button" size="sm" className="bg-blue-600 hover:bg-blue-700 text-white" onClick={keepWeekendDate}>
                    Keep
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="bg-white border-slate-200" onClick={changeWeekendDate}>
                    Change date
                  </Button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="milestone-title" className="text-slate-700">Title *</Label>
                <Input
                  id="milestone-title"
                  value={milestone.title}
                  onChange={(e) => setMilestone({ ...milestone, title: e.target.value })}
                  className={inputClass(milestoneErrors.title)}
                  maxLength={120}
                />
                <FieldError>{milestoneErrors.title}</FieldError>
              </div>
              <div>
                <Label htmlFor="milestone-date" className="text-slate-700">Target date *</Label>
                <Input
                  id="milestone-date"
                  type="date"
                  value={milestone.target_date}
                  onChange={(e) => {
                    setWeekendPrompt(false);
                    setMilestone({ ...milestone, target_date: e.target.value });
                  }}
                  className={inputClass(milestoneErrors.target_date)}
                />
                <FieldError>{milestoneErrors.target_date}</FieldError>
              </div>
            </div>

            <div>
              <Label htmlFor="milestone-description" className="text-slate-700">Description</Label>
              <Textarea
                id="milestone-description"
                value={milestone.description}
                onChange={(e) => setMilestone({ ...milestone, description: e.target.value })}
                className="min-h-[90px] border-slate-200 resize-y"
              />
            </div>

            <FeaturePicker
              label="Linked epics / features (the milestone depends on them)"
              features={features}
              selected={milestoneFeatures}
              onToggle={toggle(setMilestoneFeatures)}
            />

            <div>
              <Label className="text-slate-700">Preview on timeline</Label>
              <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-5">
                <div className="relative h-0.5 bg-slate-300">
                  <div className="absolute left-1/2 -top-1.5 -translate-x-1/2 flex flex-col items-center">
                    <span className="h-3.5 w-3.5 rotate-45 bg-blue-600" />
                    <span className="mt-3 text-sm font-medium text-slate-800 whitespace-nowrap">
                      {milestone.title.trim() || 'Milestone title'}
                    </span>
                    <span className="text-xs text-slate-500">
                      {milestone.target_date ? formatDate(milestone.target_date) : 'Target date'}
                    </span>
                  </div>
                </div>
                <div className="h-12" />
              </div>
            </div>
          </div>

          <div className="border-t border-slate-100 p-4 bg-slate-50/50 flex justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              className="border-slate-200 text-slate-700 bg-white"
              onClick={() => {
                setMilestone(emptyMilestone);
                setMilestoneFeatures([]);
                setMilestoneErrors({});
                setMilestoneBanner('');
                setWeekendPrompt(false);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-blue-600 hover:bg-blue-700 text-white"
              onClick={handleSaveMilestone}
              disabled={savingMilestone}
            >
              {savingMilestone ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}