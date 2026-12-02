import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, RotateCcw, Save, Trash2, X } from 'lucide-react';
import type { MachineGcodeKey } from '@ff3mf/shared';
import {
  ApiError,
  deleteProfileOverride,
  getProfileOverride,
  saveProfileOverride,
  type PrinterWithMaterials,
  type ProfileOverrideDetails,
} from '../lib/api';
import { useI18n, type TranslationKey } from '../lib/i18n';
import { cn } from '../lib/utils';

const ADVANCED_FIELDS = new Set<MachineGcodeKey>([
  'time_lapse_gcode',
  'printing_by_object_gcode',
  'change_extrusion_role_gcode',
  'file_start_gcode',
  'template_custom_gcode',
]);

function fieldLabelKey(field: MachineGcodeKey): TranslationKey {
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

function defaultNozzle(printer: PrinterWithMaterials): string {
  return (
    printer.nozzles.find((entry) => entry.diameter === '0.4')?.diameter ??
    printer.nozzles[0]?.diameter ??
    ''
  );
}

interface ProfileOverridesDialogProps {
  open: boolean;
  printers: PrinterWithMaterials[];
  initialPrinterId?: string;
  initialNozzle?: string;
  onClose: () => void;
  onSaved?: () => void | Promise<void>;
  onAuthRequired?: () => void;
}

export function ProfileOverridesDialog({
  open,
  printers,
  initialPrinterId,
  initialNozzle,
  onClose,
  onSaved,
  onAuthRequired,
}: ProfileOverridesDialogProps) {
  const { t } = useI18n();
  const [printerId, setPrinterId] = useState('');
  const [nozzle, setNozzle] = useState('');
  const [details, setDetails] = useState<ProfileOverrideDetails>();
  const [values, setValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const wasOpen = useRef(false);
  const authRequiredRef = useRef(onAuthRequired);
  authRequiredRef.current = onAuthRequired;

  const printer = printers.find((entry) => entry.id === printerId);
  const nozzles = printer?.nozzles ?? [];
  const fields = details?.supportedFields ?? [];
  const primaryFields = fields.filter((field) => !ADVANCED_FIELDS.has(field));
  const advancedFields = fields.filter((field) => ADVANCED_FIELDS.has(field));
  const totalBytes = useMemo(
    () =>
      fields.reduce((sum, field) => {
        const value = values[field] ?? '';
        if (value === (details?.defaults[field] ?? '')) return sum;
        return sum + byteLength(value);
      }, 0),
    [details, fields, values],
  );

  useEffect(() => {
    if (!open) {
      wasOpen.current = false;
      return;
    }
    if (wasOpen.current) return;
    wasOpen.current = true;
    const preferred =
      printers.find((entry) => entry.id === initialPrinterId) ?? printers[0] ?? undefined;
    const nextPrinterId = preferred?.id ?? '';
    setPrinterId(nextPrinterId);
    setNozzle(
      preferred?.nozzles.find((entry) => entry.diameter === initialNozzle)?.diameter ??
        (preferred ? defaultNozzle(preferred) : ''),
    );
    setError(undefined);
    setNotice(undefined);
  }, [open, printers, initialPrinterId, initialNozzle]);

  useEffect(() => {
    if (!open || printerId || printers.length === 0) return;
    const preferred =
      printers.find((entry) => entry.id === initialPrinterId) ?? printers[0] ?? undefined;
    if (!preferred) return;
    setPrinterId(preferred.id);
    setNozzle(
      preferred.nozzles.find((entry) => entry.diameter === initialNozzle)?.diameter ??
        defaultNozzle(preferred),
    );
  }, [open, printerId, printers, initialPrinterId, initialNozzle]);

  useEffect(() => {
    if (!open || !printerId || !nozzle) return;
    let cancelled = false;
    setLoading(true);
    setError(undefined);
    getProfileOverride(printerId, nozzle)
      .then((result) => {
        if (cancelled) return;
        setDetails(result);
        setValues(result.effective);
      })
      .catch((caught) => {
        if (cancelled) return;
        if (caught instanceof ApiError && caught.status === 401) {
          authRequiredRef.current?.();
          setError(t('auth.required'));
          return;
        }
        setDetails(undefined);
        setValues({});
        setError(errorText(caught, t('error.generic')));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, printerId, nozzle, t]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const choosePrinter = (nextPrinterId: string) => {
    const nextPrinter = printers.find((entry) => entry.id === nextPrinterId);
    setPrinterId(nextPrinterId);
    setNozzle(nextPrinter ? defaultNozzle(nextPrinter) : '');
    setDetails(undefined);
    setValues({});
    setError(undefined);
    setNotice(undefined);
  };

  const chooseNozzle = (nextNozzle: string) => {
    setNozzle(nextNozzle);
    setDetails(undefined);
    setValues({});
    setError(undefined);
    setNotice(undefined);
  };

  const resetField = (field: MachineGcodeKey) => {
    if (!details) return;
    setValues((current) => ({ ...current, [field]: details.defaults[field] ?? '' }));
  };

  const resetAll = () => {
    if (!details) return;
    setValues(details.defaults);
    setNotice(undefined);
  };

  const save = async () => {
    if (!details) return;
    setSaving(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const result = await saveProfileOverride(
        details.printerId,
        details.nozzle,
        Object.fromEntries(details.supportedFields.map((field) => [field, values[field] ?? ''])),
      );
      setDetails(result);
      setValues(result.effective);
      await onSaved?.();
      setNotice(result.active ? t('profiles.saved') : t('profiles.deleted'));
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        authRequiredRef.current?.();
      }
      setError(errorText(caught, t('error.generic')));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!printerId || !nozzle) return;
    setSaving(true);
    setError(undefined);
    setNotice(undefined);
    try {
      await deleteProfileOverride(printerId, nozzle);
      const result = await getProfileOverride(printerId, nozzle);
      setDetails(result);
      setValues(result.effective);
      await onSaved?.();
      setNotice(t('profiles.deleted'));
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        authRequiredRef.current?.();
      }
      setError(errorText(caught, t('error.generic')));
    } finally {
      setSaving(false);
    }
  };

  const renderField = (field: MachineGcodeKey) => {
    const value = values[field] ?? '';
    const bytes = byteLength(value);
    const overLimit = bytes > 32 * 1024;
    return (
      <label key={field} className="block border border-[var(--border)] bg-[var(--surface-2)] p-3">
        <span className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-semibold">{t(fieldLabelKey(field))}</span>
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
            onClick={() => resetField(field)}
            className="focus-ring inline-flex items-center gap-1 text-[var(--muted)] transition hover:text-[var(--text)]"
          >
            <RotateCcw className="size-3" />
            {t('profiles.resetField')}
          </button>
        </span>
      </label>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 sm:p-8"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="profiles-title"
        className="rise w-full max-w-5xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-2xl"
      >
        <div className="h-[2px] bg-[var(--accent)]" />
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] px-5 py-4 sm:px-6">
          <div>
            <div className="mono-label text-[var(--accent)]">TARGET / PROFILES</div>
            <h2 id="profiles-title" className="mt-1.5 text-lg font-semibold">
              {t('profiles.title')}
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-[var(--muted)]">
              {t('profiles.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="focus-ring rounded-sm p-1.5 text-[var(--muted)] transition hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
            aria-label={t('profiles.close')}
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="space-y-4 p-5 sm:p-6">
          {printers.length === 0 ? (
            <p className="border border-[var(--border)] bg-[var(--surface-2)] p-3 text-xs text-[var(--muted)]">
              {t('profiles.noPrinters')}
            </p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mono-label mb-1.5 block text-[var(--muted)]">
                    {t('profiles.printer')}
                  </span>
                  <select
                    value={printerId}
                    onChange={(event) => choosePrinter(event.target.value)}
                    className="focus-ring h-10 w-full rounded-sm border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"
                  >
                    {printers.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mono-label mb-1.5 block text-[var(--muted)]">
                    {t('profiles.nozzle')}
                  </span>
                  <select
                    value={nozzle}
                    onChange={(event) => chooseNozzle(event.target.value)}
                    className="focus-ring h-10 w-full rounded-sm border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"
                  >
                    {nozzles.map((entry) => (
                      <option key={entry.diameter} value={entry.diameter}>
                        {entry.diameter} mm
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2 border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
                <span className="mono-label text-[var(--muted)]">{t('profiles.status')}</span>
                <span
                  className={cn(
                    'inline-flex border px-2 py-0.5 font-mono text-[10px] font-semibold',
                    details?.active
                      ? 'border-[var(--success)]/40 text-[var(--success)]'
                      : 'border-[var(--border)] text-[var(--muted)]',
                  )}
                >
                  {details?.active ? t('profiles.active') : t('profiles.inactive')}
                </span>
                {details?.updatedAt && (
                  <span className="font-mono text-[10px] text-[var(--muted)]">
                    {new Date(details.updatedAt).toLocaleString()}
                  </span>
                )}
                <span className="ml-auto font-mono text-[10px] text-[var(--muted)]">
                  {totalBytes.toLocaleString()} / 65,536 bytes
                </span>
              </div>

              <div className="flex items-start gap-2 border border-[var(--orange)]/35 bg-[var(--orange-soft)] px-3 py-2.5 text-[11px] leading-5 text-[var(--warning)]">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>{t('profiles.warning')}</span>
              </div>

              {error && (
                <div className="border border-[var(--danger)]/35 bg-[color-mix(in_srgb,var(--danger)_10%,transparent)] px-3 py-2 text-xs leading-5 text-[var(--danger)]">
                  {error}
                </div>
              )}
              {notice && (
                <div className="border border-[var(--success)]/35 bg-[color-mix(in_srgb,var(--success)_10%,transparent)] px-3 py-2 text-xs leading-5 text-[var(--success)]">
                  {notice}
                </div>
              )}

              {loading ? (
                <div className="flex items-center gap-2 border border-[var(--border)] bg-[var(--surface-2)] p-4 text-xs text-[var(--muted)]">
                  <Loader2 className="size-4 animate-spin" />
                  {t('profiles.loading')}
                </div>
              ) : details ? (
                <div className="space-y-3">
                  {primaryFields.map(renderField)}
                  {advancedFields.length > 0 && (
                    <details className="border border-[var(--border)] bg-[var(--surface)] p-3">
                      <summary className="cursor-pointer text-xs font-semibold">
                        {t('profiles.advanced')}
                      </summary>
                      <div className="mt-3 space-y-3">{advancedFields.map(renderField)}</div>
                    </details>
                  )}
                </div>
              ) : null}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-5 py-4 sm:px-6">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={resetAll}
              disabled={!details || saving}
              className="focus-ring inline-flex items-center gap-1.5 border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs font-medium transition hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              <RotateCcw className="size-3.5" />
              {t('profiles.resetAll')}
            </button>
            <button
              type="button"
              onClick={() => void remove()}
              disabled={(!details?.active && !error) || !printerId || !nozzle || saving}
              className="focus-ring inline-flex items-center gap-1.5 border border-[var(--danger)]/35 px-3 py-2 text-xs font-medium text-[var(--danger)] transition hover:bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] disabled:opacity-50"
            >
              <Trash2 className="size-3.5" />
              {t('profiles.delete')}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="focus-ring px-3 py-2 text-xs font-medium text-[var(--muted)] transition hover:text-[var(--text)]"
            >
              {t('profiles.close')}
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={!details || saving}
              className="focus-ring inline-flex items-center gap-2 bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--accent-strong)] disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Save className="size-3.5" />
              )}
              {saving ? t('profiles.saving') : t('profiles.save')}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
