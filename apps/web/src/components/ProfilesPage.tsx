import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, Loader2, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import type { GcodeProfileListResponse, GcodeProfileSummary } from '@ff3mf/shared';
import {
  ApiError,
  deleteGcodeProfile,
  duplicateGcodeProfile,
  getGcodeProfiles,
  setDefaultGcodeProfile,
  type PrinterWithMaterials,
} from '../lib/api';
import { useI18n } from '../lib/i18n';
import { navigate, profilesPath, type AppRoute } from '../lib/router';
import { cn } from '../lib/utils';
import { ConfirmDialog } from './ConfirmDialog';
import { GcodeProfileEditor } from './GcodeProfileEditor';
import { useToast } from './Toast';

type ProfilesRoute = Extract<AppRoute, { view: 'profiles' }>;

interface ProfilesPageProps {
  printers: PrinterWithMaterials[];
  route: ProfilesRoute;
  onAuthRequired: () => void;
  onProfilesChanged: () => void | Promise<void>;
}

function defaultNozzle(printer: PrinterWithMaterials): string {
  return (
    printer.nozzles.find((entry) => entry.diameter === '0.4')?.diameter ??
    printer.nozzles[0]?.diameter ??
    ''
  );
}

function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    const details = error.details?.filter(Boolean).slice(0, 3).join(' ');
    return details ? `${error.message} ${details}` : error.message;
  }
  return error instanceof Error ? error.message : fallback;
}

function copyName(source: string, profiles: GcodeProfileSummary[]): string {
  const names = new Set(profiles.map((profile) => profile.name.toLocaleLowerCase()));
  const base = `${source.slice(0, 52)} copy`;
  let candidate = base;
  let index = 2;
  while (names.has(candidate.toLocaleLowerCase())) {
    candidate = `${base} ${index}`;
    index += 1;
  }
  return candidate;
}

export function ProfilesPage({
  printers,
  route,
  onAuthRequired,
  onProfilesChanged,
}: ProfilesPageProps) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const [printerId, setPrinterId] = useState(route.printerId ?? '');
  const [nozzle, setNozzle] = useState(route.nozzle ?? '');
  const [list, setList] = useState<GcodeProfileListResponse>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [busyId, setBusyId] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState<GcodeProfileSummary>();
  const authRef = useRef(onAuthRequired);
  const changedRef = useRef(onProfilesChanged);
  authRef.current = onAuthRequired;
  changedRef.current = onProfilesChanged;

  const printer = printers.find((entry) => entry.id === printerId) ?? printers[0];
  const nozzles = printer?.nozzles ?? [];
  const selectedNozzle =
    nozzles.find((entry) => entry.diameter === nozzle)?.diameter ??
    (printer ? defaultNozzle(printer) : '');

  useEffect(() => {
    if (printers.length === 0) return;
    const routePrinter = printers.find((entry) => entry.id === route.printerId);
    const nextPrinter =
      routePrinter ?? printers.find((entry) => entry.id === printerId) ?? printers[0];
    if (!nextPrinter) return;
    if (nextPrinter.id !== printerId) setPrinterId(nextPrinter.id);
    const routeNozzle = nextPrinter.nozzles.find((entry) => entry.diameter === route.nozzle);
    const nextNozzle =
      routeNozzle?.diameter ??
      nextPrinter.nozzles.find((entry) => entry.diameter === nozzle)?.diameter ??
      defaultNozzle(nextPrinter);
    if (nextNozzle !== nozzle) setNozzle(nextNozzle);
  }, [printers, route.printerId, route.nozzle, printerId, nozzle]);

  useEffect(() => {
    if (printers.length === 0) setLoading(false);
  }, [printers.length]);

  const refresh = useCallback(
    async (signal?: { cancelled: boolean }) => {
      if (!printerId || !selectedNozzle) return;
      setLoading(true);
      setError(undefined);
      try {
        const result = await getGcodeProfiles(printerId, selectedNozzle);
        if (signal?.cancelled) return;
        setList(result);
      } catch (caught) {
        if (signal?.cancelled) return;
        if (caught instanceof ApiError && caught.status === 401) {
          authRef.current();
          return;
        }
        setError(errorText(caught, t('error.generic')));
      } finally {
        if (!signal?.cancelled) setLoading(false);
      }
    },
    [printerId, selectedNozzle, t],
  );

  useEffect(() => {
    const signal = { cancelled: false };
    void refresh(signal);
    return () => {
      signal.cancelled = true;
    };
  }, [refresh]);

  const selectTarget = (nextPrinterId: string, nextNozzle?: string) => {
    const nextPrinter = printers.find((entry) => entry.id === nextPrinterId);
    const targetNozzle =
      nextNozzle ??
      nextPrinter?.nozzles.find((entry) => entry.diameter === nozzle)?.diameter ??
      (nextPrinter ? defaultNozzle(nextPrinter) : '');
    setPrinterId(nextPrinterId);
    setNozzle(targetNozzle);
    navigate(profilesPath(nextPrinterId, targetNozzle));
  };

  const changed = async () => {
    await refresh();
    await changedRef.current();
  };

  const makeStockDefault = async () => {
    if (!list || !printerId || !selectedNozzle) return;
    setBusyId('stock');
    try {
      const result = await setDefaultGcodeProfile(printerId, selectedNozzle, null, list.revision);
      setList(result);
      showToast(t('profiles.toastStockDefault'), 'success');
      await changedRef.current();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) authRef.current();
      showToast(errorText(caught, t('error.generic')), 'error');
    } finally {
      setBusyId(undefined);
    }
  };

  const makeDefault = async (profile: GcodeProfileSummary) => {
    if (!list || !printerId || !selectedNozzle) return;
    setBusyId(profile.id);
    try {
      const result = await setDefaultGcodeProfile(
        printerId,
        selectedNozzle,
        profile.id,
        list.revision,
      );
      setList(result);
      showToast(t('profiles.toastDefault'), 'success');
      await changedRef.current();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) authRef.current();
      showToast(errorText(caught, t('error.generic')), 'error');
    } finally {
      setBusyId(undefined);
    }
  };

  const duplicate = async (profile: GcodeProfileSummary) => {
    if (!list || !printerId || !selectedNozzle) return;
    setBusyId(profile.id);
    try {
      const result = await duplicateGcodeProfile(
        printerId,
        selectedNozzle,
        profile.id,
        copyName(profile.name, list.profiles),
      );
      showToast(t('profiles.toastDuplicated'), 'success');
      await changed();
      navigate(profilesPath(printerId, selectedNozzle, result.id));
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) authRef.current();
      showToast(errorText(caught, t('error.generic')), 'error');
    } finally {
      setBusyId(undefined);
    }
  };

  const remove = async () => {
    if (!confirmDelete || !printerId || !selectedNozzle) return;
    const profile = confirmDelete;
    setBusyId(profile.id);
    try {
      await deleteGcodeProfile(printerId, selectedNozzle, profile.id);
      setConfirmDelete(undefined);
      showToast(t('profiles.toastDeleted'), 'success');
      await changed();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) authRef.current();
      showToast(errorText(caught, t('error.generic')), 'error');
    } finally {
      setBusyId(undefined);
    }
  };

  if (route.mode !== 'list' && printer && selectedNozzle) {
    return (
      <GcodeProfileEditor
        printer={printer}
        nozzle={selectedNozzle}
        profileId={route.mode === 'edit' ? route.profileId : undefined}
        mode={route.mode}
        onBack={() => navigate(profilesPath(printerId, selectedNozzle))}
        onSaved={(profile, created) => {
          void changed().then(() => {
            if (created) navigate(profilesPath(printerId, selectedNozzle, profile.id));
          });
        }}
        onDeleted={() => {
          void changed().then(() => navigate(profilesPath(printerId, selectedNozzle)));
        }}
        onChanged={() => void changed()}
        onAuthRequired={onAuthRequired}
      />
    );
  }

  return (
    <div className="space-y-4 rise">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
        <button
          type="button"
          onClick={() => navigate('#/')}
          className="focus-ring inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-[var(--muted)] transition hover:text-[var(--text)]"
        >
          <ArrowLeft className="size-3.5" />
          {t('profiles.backToConverter')}
        </button>
        <div className="font-mono text-[10px] text-[var(--muted)]">
          {printer ? `${printer.name} · ${selectedNozzle} mm` : t('profiles.loading')}
        </div>
      </div>

      <section className="surface overflow-hidden">
        <div className="h-[2px] bg-[var(--accent)]" />
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] p-5 sm:p-6">
          <div>
            <div className="mono-label text-[var(--accent)]">TARGET / PROFILES</div>
            <h1 className="mt-1.5 text-xl font-semibold tracking-tight">
              {t('profiles.libraryTitle')}
            </h1>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-[var(--muted)]">
              {t('profiles.librarySubtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate(profilesPath(printerId, selectedNozzle, 'new'))}
            disabled={!printer || !selectedNozzle}
            className="focus-ring inline-flex items-center gap-2 bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--accent-strong)] disabled:opacity-50"
          >
            <Plus className="size-3.5" />
            {t('profiles.newProfile')}
          </button>
        </div>

        <div className="grid gap-3 border-b border-[var(--border)] p-5 sm:grid-cols-2 sm:p-6">
          <label className="block">
            <span className="mono-label mb-1.5 block text-[var(--muted)]">
              {t('profiles.printer')}
            </span>
            <select
              value={printerId}
              onChange={(event) => selectTarget(event.target.value)}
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
              value={selectedNozzle}
              onChange={(event) => selectTarget(printerId, event.target.value)}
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

        <div className="space-y-3 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="mono-label text-[var(--muted)]">
              {t('profiles.savedForTarget', { count: list?.profiles.length ?? 0 })}
            </div>
            <div className="flex items-center gap-3">
              {list?.defaultProfileId && (
                <button
                  type="button"
                  onClick={() => void makeStockDefault()}
                  disabled={Boolean(busyId)}
                  className="focus-ring font-mono text-[10px] text-[var(--muted)] underline decoration-[var(--border-strong)] underline-offset-4 transition hover:text-[var(--text)] disabled:opacity-50"
                >
                  {t('profiles.useStockDefault')}
                </button>
              )}
              <span className="font-mono text-[10px] text-[var(--muted)]">
                {t('profiles.defaultHint')}
              </span>
            </div>
          </div>

          {error && (
            <div className="border border-[var(--danger)]/35 bg-[color-mix(in_srgb,var(--danger)_10%,transparent)] px-3 py-2 text-xs leading-5 text-[var(--danger)]">
              {error}
            </div>
          )}

          {error ? null : loading ? (
            <div className="flex items-center gap-2 border border-[var(--border)] bg-[var(--surface-2)] p-4 text-xs text-[var(--muted)]">
              <Loader2 className="size-4 animate-spin" />
              {t('profiles.loading')}
            </div>
          ) : list && list.profiles.length > 0 ? (
            <div className="grid gap-3 lg:grid-cols-2">
              {list.profiles.map((profile) => {
                const busy = busyId === profile.id;
                return (
                  <article
                    key={profile.id}
                    className={cn(
                      'border bg-[var(--surface)] p-4',
                      profile.default
                        ? 'border-[var(--accent)]/50 shadow-[inset_0_0_0_1px_var(--accent)]'
                        : 'border-[var(--border)]',
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="truncate text-sm font-semibold">{profile.name}</h2>
                          {profile.default && (
                            <span className="inline-flex items-center gap-1 border border-[var(--success)]/40 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[var(--success)]">
                              <Check className="size-2.5" />
                              {t('profiles.default')}
                            </span>
                          )}
                        </div>
                        {profile.notes && (
                          <p className="mt-1 line-clamp-2 text-[11px] leading-5 text-[var(--muted)]">
                            {profile.notes}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-[var(--muted)]">
                        {t('profiles.fieldCount', { count: profile.fields })}
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                      <span className="font-mono text-[10px] text-[var(--muted)]">
                        {new Date(profile.updatedAt).toLocaleString()}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            navigate(profilesPath(printerId, selectedNozzle, profile.id))
                          }
                          className="focus-ring inline-flex items-center gap-1 border border-[var(--border)] px-2 py-1.5 text-[10px] font-medium transition hover:border-[var(--accent)]"
                        >
                          <Pencil className="size-3" />
                          {t('profiles.edit')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void duplicate(profile)}
                          disabled={Boolean(busyId)}
                          className="focus-ring inline-flex items-center gap-1 border border-[var(--border)] px-2 py-1.5 text-[10px] font-medium transition hover:border-[var(--accent)] disabled:opacity-50"
                        >
                          {busy ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <Copy className="size-3" />
                          )}
                          {t('profiles.duplicate')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void makeDefault(profile)}
                          disabled={profile.default || Boolean(busyId)}
                          className="focus-ring inline-flex items-center gap-1 border border-[var(--border)] px-2 py-1.5 text-[10px] font-medium transition hover:border-[var(--accent)] disabled:opacity-50"
                        >
                          <Star className="size-3" />
                          {t('profiles.setDefault')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(profile)}
                          disabled={Boolean(busyId)}
                          className="focus-ring inline-flex items-center gap-1 border border-[var(--danger)]/30 px-2 py-1.5 text-[10px] font-medium text-[var(--danger)] transition hover:bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] disabled:opacity-50"
                        >
                          <Trash2 className="size-3" />
                          {t('profiles.delete')}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="border border-dashed border-[var(--border-strong)] bg-[var(--surface-2)] p-6 text-center">
              <div className="text-sm font-semibold">{t('profiles.emptyTitle')}</div>
              <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-[var(--muted)]">
                {t('profiles.emptyHelp')}
              </p>
              <button
                type="button"
                onClick={() => navigate(profilesPath(printerId, selectedNozzle, 'new'))}
                className="focus-ring mt-4 inline-flex items-center gap-2 bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--accent-strong)]"
              >
                <Plus className="size-3.5" />
                {t('profiles.newProfile')}
              </button>
            </div>
          )}

          <div className="border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-[11px] leading-5 text-[var(--muted)]">
            {t('profiles.stockNote')}
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title={t('profiles.deleteTitle')}
        message={t('profiles.deleteHelp', { name: confirmDelete?.name ?? '' })}
        confirmLabel={t('profiles.delete')}
        cancelLabel={t('profiles.cancel')}
        danger
        busy={Boolean(busyId)}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(undefined)}
      />
    </div>
  );
}
