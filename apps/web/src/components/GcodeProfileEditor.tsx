import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  FlaskConical,
  Loader2,
  RotateCcw,
  Save,
  Star,
  Trash2,
} from 'lucide-react';
import {
  POST_PROCESS_KEY,
  type GcodeProfileDetail,
  type GcodeProfileListResponse,
  type ProfileOverrideKey,
} from '@ff3mf/shared';
import {
  ApiError,
  deleteGcodeProfile,
  getGcodeProfile,
  getGcodeProfiles,
  setDefaultGcodeProfile,
  updateGcodeProfile,
  createGcodeProfile,
  type PrinterWithMaterials,
} from '../lib/api';
import { useI18n, type TranslationKey } from '../lib/i18n';
import { cn } from '../lib/utils';
import { useToast } from './Toast';
import { ConfirmDialog } from './ConfirmDialog';

const FIELD_LIMIT = 32 * 1024;
const TOTAL_LIMIT = 64 * 1024;

const ADVANCED_FIELDS = new Set<ProfileOverrideKey>([
  'time_lapse_gcode',
  'printing_by_object_gcode',
  'change_extrusion_role_gcode',
  'file_start_gcode',
  'template_custom_gcode',
]);

const GROUP_KEYS: Array<{ titleKey: TranslationKey; fields: ProfileOverrideKey[] }> = [
  {
    titleKey: 'profiles.groupStartEnd',
    fields: ['machine_start_gcode', 'machine_end_gcode'],
  },
  {
    titleKey: 'profiles.groupLayers',
    fields: ['before_layer_change_gcode', 'layer_change_gcode'],
  },
  {
    titleKey: 'profiles.groupFilament',
    fields: ['change_filament_gcode', 'machine_pause_gcode'],
  },
  {
    titleKey: 'profiles.groupPostProcessing',
    fields: [POST_PROCESS_KEY],
  },
];

function fieldLabelKey(field: ProfileOverrideKey): TranslationKey {
  return `gcode.field.${field}` as TranslationKey;
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    const details = error.details?.filter(Boolean).slice(0, 3).join(' ');
    return details ? `${error.message} ${details}` : error.message;
  }
  return error instanceof Error ? error.message : fallback;
}

function snapshot(name: string, notes: string, values: Record<string, string>): string {
  return JSON.stringify({ name, notes, values });
}

interface GcodeProfileEditorProps {
  printer: PrinterWithMaterials;
  nozzle: string;
  profileId?: string;
  mode: 'new' | 'edit';
  onBack: () => void;
  onSaved: (profile: GcodeProfileDetail, created: boolean) => void;
  onDeleted: () => void;
  onChanged: () => void;
  onAuthRequired: () => void;
}

export function GcodeProfileEditor({
  printer,
  nozzle,
  profileId,
  mode,
  onBack,
  onSaved,
  onDeleted,
  onChanged,
  onAuthRequired,
}: GcodeProfileEditorProps) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const [list, setList] = useState<GcodeProfileListResponse>();
  const [detail, setDetail] = useState<GcodeProfileDetail>();
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [baseline, setBaseline] = useState('');
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const authRef = useRef(onAuthRequired);
  const tRef = useRef(t);
  authRef.current = onAuthRequired;
  tRef.current = t;
  const savedTimer = useRef<number | undefined>(undefined);

  const fields = detail?.supportedFields ?? list?.supportedFields ?? [];
  const defaults = detail?.defaults ?? list?.defaults ?? {};
  const currentSnapshot = useMemo(() => snapshot(name, notes, values), [name, notes, values]);
  const dirty = !loading && currentSnapshot !== baseline;
  const overriddenFields = fields.filter(
    (field) => (values[field] ?? '') !== (defaults[field] ?? ''),
  );
  const totalBytes = overriddenFields.reduce(
    (sum, field) => sum + byteLength(values[field] ?? ''),
    0,
  );
  const fieldTooLarge = fields.some((field) => byteLength(values[field] ?? '') > FIELD_LIMIT);
  const canSave =
    !loading &&
    !saving &&
    name.trim().length > 0 &&
    dirty &&
    !fieldTooLarge &&
    totalBytes <= TOTAL_LIMIT;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(undefined);
    setSaved(false);
    const request =
      mode === 'edit' && profileId
        ? getGcodeProfile(printer.id, nozzle, profileId).then((result) => {
            if (cancelled) return;
            setDetail(result);
            setList(undefined);
            setName(result.name);
            setNotes(result.notes ?? '');
            setValues(result.effective);
            setRevision(result.revision);
            setBaseline(snapshot(result.name, result.notes ?? '', result.effective));
          })
        : getGcodeProfiles(printer.id, nozzle).then((result) => {
            if (cancelled) return;
            setList(result);
            setDetail(undefined);
            setName('');
            setNotes('');
            setValues(result.defaults);
            setRevision(result.revision);
            setBaseline(snapshot('', '', result.defaults));
          });
    request
      .catch((caught) => {
        if (cancelled) return;
        if (caught instanceof ApiError && caught.status === 401) {
          authRef.current();
          setError(t('auth.required'));
          return;
        }
        setError(errorText(caught, tRef.current('error.generic')));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [printer.id, nozzle, profileId, mode]);

  useEffect(() => {
    if (dirty) setSaved(false);
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    return () => {
      if (savedTimer.current) window.clearTimeout(savedTimer.current);
    };
  }, []);

  const attemptBack = () => {
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    onBack();
  };

  const markSaved = () => {
    setSaved(true);
    if (savedTimer.current) window.clearTimeout(savedTimer.current);
    savedTimer.current = window.setTimeout(() => setSaved(false), 4_000);
  };

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(undefined);
    const overrides: Record<string, string | null> = Object.fromEntries(
      fields.map((field) => [field, values[field] ?? '']),
    );
    try {
      let result: GcodeProfileDetail;
      if (mode === 'edit' && profileId) {
        result = await updateGcodeProfile(printer.id, nozzle, profileId, {
          name,
          notes,
          overrides,
          revision,
        });
      } else {
        result = await createGcodeProfile(printer.id, nozzle, { name, notes, overrides });
      }
      setDetail(result);
      setList(undefined);
      setName(result.name);
      setNotes(result.notes ?? '');
      setValues(result.effective);
      setRevision(result.revision);
      setBaseline(snapshot(result.name, result.notes ?? '', result.effective));
      markSaved();
      showToast(mode === 'edit' ? t('profiles.toastSaved') : t('profiles.toastCreated'), 'success');
      onSaved(result, mode !== 'edit');
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) authRef.current();
      const message = errorText(caught, t('error.generic'));
      setError(message);
      showToast(message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!detail) return;
    setSaving(true);
    try {
      await deleteGcodeProfile(printer.id, nozzle, detail.id);
      showToast(t('profiles.toastDeleted'), 'success');
      setConfirmDelete(false);
      onDeleted();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) authRef.current();
      const message = errorText(caught, t('error.generic'));
      setError(message);
      showToast(message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const makeDefault = async () => {
    if (!detail || detail.default) return;
    setSaving(true);
    try {
      const result = await setDefaultGcodeProfile(printer.id, nozzle, detail.id, revision);
      setDetail({ ...detail, default: true });
      setRevision(result.revision);
      markSaved();
      showToast(t('profiles.toastDefault'), 'success');
      onChanged();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) authRef.current();
      const message = errorText(caught, t('error.generic'));
      setError(message);
      showToast(message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const insertTestMarkers = () => {
    const next = { ...values };
    if (
      fields.includes('machine_start_gcode') &&
      !next.machine_start_gcode?.includes('FF3MF CUSTOM START TEST')
    ) {
      next.machine_start_gcode = `; FF3MF CUSTOM START TEST\n${next.machine_start_gcode ?? ''}`;
    }
    if (
      fields.includes('machine_end_gcode') &&
      !next.machine_end_gcode?.includes('FF3MF CUSTOM END TEST')
    ) {
      next.machine_end_gcode = `${next.machine_end_gcode ?? ''}\n; FF3MF CUSTOM END TEST\nM400`;
    }
    const layerField = fields.includes('layer_change_gcode')
      ? 'layer_change_gcode'
      : fields.includes('before_layer_change_gcode')
        ? 'before_layer_change_gcode'
        : undefined;
    if (layerField && !next[layerField]?.includes('FF3MF CUSTOM LAYER')) {
      next[layerField] = `${next[layerField] ?? ''}\n; FF3MF CUSTOM LAYER [layer_num]`;
    }
    setValues(next);
    showToast(t('profiles.toastMarkers'), 'info');
  };

  const renderField = (field: ProfileOverrideKey) => {
    const value = values[field] ?? '';
    const bytes = byteLength(value);
    const overLimit = bytes > FIELD_LIMIT;
    const overridden = value !== (defaults[field] ?? '');
    return (
      <label key={field} className="block border border-[var(--border)] bg-[var(--surface-2)] p-3">
        <span className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="flex items-center gap-2 text-sm font-semibold">
            {t(fieldLabelKey(field))}
            {overridden && (
              <span className="border border-[var(--accent)]/35 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[var(--accent)]">
                {t('profiles.overridden')}
              </span>
            )}
          </span>
          <span className="font-mono text-[10px] text-[var(--muted)]">{field}</span>
        </span>
        <textarea
          value={value}
          aria-label={t(fieldLabelKey(field))}
          onChange={(event) => {
            const next = event.target.value;
            setValues((current) => ({ ...current, [field]: next }));
          }}
          spellCheck={false}
          rows={field === 'machine_start_gcode' ? 8 : field === 'machine_end_gcode' ? 5 : 3}
          className={cn(
            'focus-ring mt-2 w-full rounded-sm border bg-[var(--surface)] p-2.5 font-mono text-[11px] leading-5',
            overLimit ? 'border-[var(--danger)]' : 'border-[var(--border)]',
          )}
        />
        <span className="mt-1.5 flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--muted)]">
          <span className={overLimit ? 'text-[var(--danger)]' : undefined}>
            {bytes.toLocaleString()} bytes
          </span>
          <button
            type="button"
            onClick={() => setValues((current) => ({ ...current, [field]: defaults[field] ?? '' }))}
            className="focus-ring inline-flex items-center gap-1 text-[var(--muted)] transition hover:text-[var(--text)]"
          >
            <RotateCcw className="size-3" />
            {t('profiles.resetField')}
          </button>
        </span>
      </label>
    );
  };

  const groupedFields = GROUP_KEYS.map((group) => ({
    ...group,
    fields: group.fields.filter((field) => fields.includes(field)),
  })).filter((group) => group.fields.length > 0);
  const grouped = new Set(groupedFields.flatMap((group) => group.fields));
  const ungrouped = fields.filter((field) => !grouped.has(field) && !ADVANCED_FIELDS.has(field));
  const advanced = fields.filter((field) => ADVANCED_FIELDS.has(field));

  return (
    <div className="space-y-4 rise">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
        <button
          type="button"
          onClick={attemptBack}
          className="focus-ring inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-[var(--muted)] transition hover:text-[var(--text)]"
        >
          <ArrowLeft className="size-3.5" />
          {t('profiles.backToList')}
        </button>
        <div className="font-mono text-[10px] text-[var(--muted)]">
          {printer.name} · {nozzle} mm
        </div>
      </div>

      <section className="surface overflow-hidden">
        <div className="h-[2px] bg-[var(--accent)]" />
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] p-5 sm:p-6">
          <div>
            <div className="mono-label text-[var(--accent)]">
              {mode === 'new' ? 'PROFILES / NEW' : 'PROFILES / EDIT'}
            </div>
            <h1 className="mt-1.5 text-xl font-semibold tracking-tight">
              {mode === 'new' ? t('profiles.newTitle') : name || t('profiles.editTitle')}
            </h1>
            <p className="mt-1 text-xs text-[var(--muted)]">
              {mode === 'new' ? t('profiles.newHelp') : detail?.notes || t('profiles.editHelp')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {detail?.default && (
              <span className="inline-flex items-center gap-1 border border-[var(--success)]/40 px-2 py-1 font-mono text-[10px] font-semibold text-[var(--success)]">
                <Star className="size-3" />
                {t('profiles.default')}
              </span>
            )}
            {mode === 'edit' && (
              <button
                type="button"
                onClick={() => void makeDefault()}
                disabled={!detail || detail.default || saving}
                className="focus-ring inline-flex items-center gap-1.5 border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1.5 text-[11px] font-medium transition hover:border-[var(--accent)] disabled:opacity-50"
              >
                <Star className="size-3.5" />
                {t('profiles.setDefault')}
              </button>
            )}
            <button
              type="button"
              onClick={insertTestMarkers}
              className="focus-ring inline-flex items-center gap-1.5 border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1.5 text-[11px] font-medium transition hover:border-[var(--accent)]"
            >
              <FlaskConical className="size-3.5" />
              {t('profiles.insertMarkers')}
            </button>
          </div>
        </div>

        <div className="space-y-4 p-5 sm:p-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mono-label mb-1.5 block text-[var(--muted)]">
                {t('profiles.name')}
              </span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={60}
                placeholder={t('profiles.namePlaceholder')}
                className="focus-ring h-10 w-full rounded-sm border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"
              />
            </label>
            <label className="block">
              <span className="mono-label mb-1.5 block text-[var(--muted)]">
                {t('profiles.notes')}
              </span>
              <input
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={240}
                placeholder={t('profiles.notesPlaceholder')}
                className="focus-ring h-10 w-full rounded-sm border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 font-mono text-[10px] text-[var(--muted)]">
            <span>
              {t('profiles.overriddenCount', {
                count: overriddenFields.length,
                total: fields.length,
              })}
            </span>
            <span className={totalBytes > TOTAL_LIMIT ? 'text-[var(--danger)]' : undefined}>
              {totalBytes.toLocaleString()} / 65,536 bytes
            </span>
          </div>

          <div className="flex items-start gap-2 border border-[var(--orange)]/35 bg-[var(--orange-soft)] px-3 py-2.5 text-[11px] leading-5 text-[var(--warning)]">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>{t('profiles.warning')}</span>
          </div>

          {error && (
            <div className="flex items-start gap-2 border border-[var(--danger)]/35 bg-[color-mix(in_srgb,var(--danger)_10%,transparent)] px-3 py-2 text-xs leading-5 text-[var(--danger)]">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="flex items-center gap-2 border border-[var(--border)] bg-[var(--surface-2)] p-4 text-xs text-[var(--muted)]">
              <Loader2 className="size-4 animate-spin" />
              {t('profiles.loading')}
            </div>
          ) : (
            <div className="space-y-5">
              {groupedFields.map((group) => (
                <div key={group.titleKey}>
                  <div className="mono-label mb-2 text-[var(--muted)]">{t(group.titleKey)}</div>
                  {group.fields.includes(POST_PROCESS_KEY) && (
                    <p className="mb-2 text-[11px] leading-5 text-[var(--muted)]">
                      {t('profiles.postProcessHelp')}
                    </p>
                  )}
                  <div className="space-y-3">{group.fields.map(renderField)}</div>
                </div>
              ))}
              {ungrouped.length > 0 && (
                <div>
                  <div className="mono-label mb-2 text-[var(--muted)]">
                    {t('profiles.groupOther')}
                  </div>
                  <div className="space-y-3">{ungrouped.map(renderField)}</div>
                </div>
              )}
              {advanced.length > 0 && (
                <details className="border border-[var(--border)] bg-[var(--surface)] p-3">
                  <summary className="cursor-pointer text-xs font-semibold">
                    {t('profiles.advanced')}
                  </summary>
                  <div className="mt-3 space-y-3">{advanced.map(renderField)}</div>
                </details>
              )}
            </div>
          )}
        </div>

        <div className="sticky bottom-0 z-20 border-t border-[var(--border)] bg-[var(--surface)] px-5 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              {error ? (
                <span className="font-mono text-[10px] text-[var(--danger)]">
                  {t('profiles.saveFailed')}
                </span>
              ) : saved ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-[var(--success)]">
                  <Check className="size-3.5" />
                  {t('profiles.savedStatus')}
                </span>
              ) : dirty ? (
                <span className="font-mono text-[10px] text-[var(--orange)]">
                  {t('profiles.unsaved')}
                </span>
              ) : (
                <span className="font-mono text-[10px] text-[var(--muted)]">
                  {t('profiles.noChanges')}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {mode === 'edit' && (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  disabled={saving || !detail}
                  className="focus-ring inline-flex items-center gap-1.5 border border-[var(--danger)]/35 px-3 py-2 text-xs font-medium text-[var(--danger)] transition hover:bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] disabled:opacity-50"
                >
                  <Trash2 className="size-3.5" />
                  {t('profiles.delete')}
                </button>
              )}
              <button
                type="button"
                onClick={attemptBack}
                disabled={saving}
                className="focus-ring px-3 py-2 text-xs font-medium text-[var(--muted)] transition hover:text-[var(--text)] disabled:opacity-50"
              >
                {t('profiles.cancel')}
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={!canSave}
                className="focus-ring inline-flex items-center gap-2 bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--accent-strong)] disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Save className="size-3.5" />
                )}
                {saving
                  ? t('profiles.saving')
                  : mode === 'new'
                    ? t('profiles.create')
                    : t('profiles.save')}
              </button>
            </div>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={confirmDelete}
        title={t('profiles.deleteTitle')}
        message={t('profiles.deleteHelp', { name: detail?.name ?? name })}
        confirmLabel={t('profiles.delete')}
        cancelLabel={t('profiles.cancel')}
        danger
        busy={saving}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      />
      <ConfirmDialog
        open={confirmDiscard}
        title={t('profiles.discardTitle')}
        message={t('profiles.discardHelp')}
        confirmLabel={t('profiles.discard')}
        cancelLabel={t('profiles.cancel')}
        danger
        onConfirm={() => {
          setConfirmDiscard(false);
          onBack();
        }}
        onCancel={() => setConfirmDiscard(false)}
      />
    </div>
  );
}
