import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson2,
  Layers3,
  Palette,
  RotateCcw,
  Settings2,
  ExternalLink,
} from 'lucide-react';
import type { ChangeEntry, ConversionReport } from '@ff3mf/shared';
import { formatBytes, formatDuration, downloadUrl, type JobResponse } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { cn } from '../lib/utils';

type Tab = 'settings' | 'filaments' | 'plates';
type Filter = 'all' | 'kept' | 'changed' | 'dropped';

const MAX_PREVIEW_CHARS = 120;

function previewText(value: string): string {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > MAX_PREVIEW_CHARS ? `${text.slice(0, MAX_PREVIEW_CHARS - 1)}…` : text;
}

function fullValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function formatValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  if (Array.isArray(value)) {
    return previewText(value.map((entry) => String(entry)).join(', '));
  }
  if (typeof value === 'object') {
    return previewText(JSON.stringify(value));
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return previewText(String(value));
}

function DecisionBadge({ entry }: { entry: ChangeEntry }) {
  const { t } = useI18n();
  const className =
    entry.decision === 'kept'
      ? 'badge-kept'
      : entry.decision === 'dropped'
        ? 'badge-dropped'
        : 'badge-changed';
  return (
    <span
      className={cn(
        'inline-flex border px-2 py-0.5 font-mono text-[10px] font-semibold',
        className,
      )}
    >
      {t(`decision.${entry.decision}` as 'decision.kept')}
    </span>
  );
}

function SummaryCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: string | number;
  accent?: boolean;
}) {
  return (
    <div
      className={cn(
        'border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3',
        accent && 'border-[var(--accent)]/35 bg-[var(--accent-soft)]',
      )}
    >
      <div className="mono-label text-[var(--muted)]">{label}</div>
      <div
        className={cn(
          'mt-1 text-xl font-semibold tracking-tight',
          accent && 'text-[var(--accent)]',
        )}
      >
        {value}
      </div>
    </div>
  );
}

function FlashStudioGuide() {
  const { t } = useI18n();
  return (
    <section className="surface rounded p-5 sm:p-6">
      <div className="flex items-center gap-2">
        <ExternalLink className="size-4 text-[var(--accent)]" />
        <h2 className="text-base font-semibold">{t('flash.title')}</h2>
      </div>
      <ol className="mt-4 grid gap-2.5 sm:grid-cols-2">
        {[1, 2, 3, 4].map((step) => (
          <li
            key={step}
            className="flex gap-3 border border-[var(--border)] bg-[var(--surface-2)] p-3"
          >
            <span className="grid size-6 shrink-0 place-items-center border border-[var(--accent)]/35 bg-[var(--accent-soft)] font-mono text-[10px] font-semibold text-[var(--accent)]">
              {step}
            </span>
            <span className="text-xs leading-5 text-[var(--muted)]">
              {t(`flash.step${step}` as 'flash.step1')}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-4 rounded-sm border border-[var(--orange)]/30 bg-[var(--orange-soft)] px-3 py-2 text-xs leading-5 text-[var(--warning)]">
        {t('flash.note')}
      </p>
    </section>
  );
}

export function ReportView({
  job,
  report,
  onNew,
}: {
  job: JobResponse;
  report: ConversionReport;
  onNew: () => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('settings');
  const [filter, setFilter] = useState<Filter>('all');

  const filtered = useMemo(() => {
    if (filter === 'all') return report.settings;
    if (filter === 'kept') return report.settings.filter((entry) => entry.decision === 'kept');
    if (filter === 'dropped')
      return report.settings.filter((entry) => entry.decision === 'dropped');
    return report.settings.filter((entry) =>
      ['translated', 'clamped', 'replaced'].includes(entry.decision),
    );
  }, [filter, report.settings]);

  const downloadReport = () => {
    const blob = new Blob([`${JSON.stringify(report, null, 2)}\n`], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${report.source.fileName.replace(/\.3mf$/i, '')}_report.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const tabs: Array<{ id: Tab; label: string; icon: typeof Settings2 }> = [
    { id: 'settings', label: t('tabs.settings'), icon: Settings2 },
    { id: 'filaments', label: t('tabs.filaments'), icon: Palette },
    { id: 'plates', label: t('tabs.plates'), icon: Layers3 },
  ];

  const filters: Array<{ id: Filter; label: string }> = [
    { id: 'all', label: t('filter.all') },
    { id: 'kept', label: t('filter.kept') },
    { id: 'changed', label: t('filter.changed') },
    { id: 'dropped', label: t('filter.dropped') },
  ];

  return (
    <div className="space-y-4 rise">
      <section className="surface overflow-hidden rounded">
        <div className="border-b-2 border-l-4 border-b-[var(--border)] border-l-[var(--accent)] bg-[var(--surface)] p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="flex gap-4">
              <div className="grid size-12 shrink-0 place-items-center border border-[var(--success)]/35 bg-[color-mix(in_srgb,var(--success)_10%,var(--surface))] text-[var(--success)]">
                <CheckCircle2 className="size-6" />
              </div>
              <div>
                <div className="mono-label text-[var(--success)]">OUTPUT / READY</div>
                <h2 className="mt-1.5 text-xl font-semibold tracking-tight sm:text-2xl">
                  {t('result.title')}
                </h2>
                <p className="mt-1 max-w-xl text-sm leading-6 text-[var(--muted)]">
                  {t('result.subtitle')}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={downloadUrl(job.id)}
                className="focus-ring inline-flex items-center gap-2 bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-strong)]"
              >
                <Download className="size-4" />
                {t('result.download')}
              </a>
              <button
                type="button"
                onClick={onNew}
                className="focus-ring inline-flex items-center gap-2 border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium transition hover:border-[var(--accent)]"
              >
                <RotateCcw className="size-4" />
                {t('result.new')}
              </button>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <SummaryCard
              label={t('result.targetPrinter')}
              value={report.target.printerName}
              accent
            />
            <SummaryCard label={t('result.targetProcess')} value={report.target.processName} />
            <SummaryCard
              label={t('result.duration')}
              value={formatDuration(report.stats.durationMs)}
            />
            <SummaryCard
              label={t('result.download')}
              value={formatBytes(report.stats.outputBytes)}
            />
          </div>
        </div>

        {report.target.customGcode?.fields.length ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-5 py-3 font-mono text-[10px] text-[var(--muted)] sm:px-6">
            <span className="mono-label text-[var(--accent)]">
              {t('result.customGcode', {
                profile: report.target.customGcode.profileName ?? 'Custom G-code',
                fields: report.target.customGcode.fields.join(', '),
              })}
            </span>
          </div>
        ) : null}

        {report.warnings.length > 0 && (
          <div className="border-b border-[var(--border)] p-5 sm:p-6">
            <div className="mb-2 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--muted)]">
              <AlertTriangle className="size-3.5" /> {t('result.warnings')}
            </div>
            <ul className="space-y-1.5">
              {report.warnings.map((warning) => (
                <li
                  key={warning}
                  className="rounded-sm border border-[var(--orange)]/25 bg-[var(--orange-soft)] px-3 py-2 text-xs leading-5 text-[var(--warning)]"
                >
                  {warning}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 pt-5 sm:px-6">
          <div>
            <div className="text-sm font-semibold">{t('result.report')}</div>
            <p className="mt-0.5 text-[11px] text-[var(--muted)]">{t('result.reportHelp')}</p>
          </div>
          <button
            type="button"
            onClick={downloadReport}
            className="focus-ring inline-flex items-center gap-1.5 rounded-sm border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--muted)] transition hover:text-[var(--text)]"
          >
            <FileJson2 className="size-3.5" />
            {t('result.downloadReport')}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 sm:px-6">
          <div className="flex gap-1 overflow-x-auto">
            {tabs.map((entry) => {
              const Icon = entry.icon;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setTab(entry.id)}
                  className={cn(
                    'focus-ring inline-flex items-center gap-2 border-b-2 px-3 py-2.5 font-mono text-[10px] font-medium uppercase tracking-wider transition',
                    tab === entry.id
                      ? 'border-[var(--accent)] text-[var(--text)]'
                      : 'border-transparent text-[var(--muted)] hover:text-[var(--text)]',
                  )}
                >
                  <Icon className="size-3.5" />
                  {entry.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          {tab === 'settings' && (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-1.5">
                {filters.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setFilter(entry.id)}
                    className={cn(
                      'focus-ring border px-2.5 py-1 font-mono text-[10px] font-medium transition',
                      filter === entry.id
                        ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]',
                    )}
                  >
                    {entry.label}
                  </button>
                ))}
                <span className="ml-auto text-[10px] text-[var(--muted)]">
                  {filtered.length} / {report.settings.length}
                </span>
              </div>
              <div className="max-h-[520px] overflow-auto rounded-sm border border-[var(--border)] scroll-thin">
                <table className="w-full min-w-[760px] table-fixed border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-[var(--surface-2)] font-mono text-[10px] uppercase tracking-wider text-[var(--muted)]">
                    <tr>
                      <th className="w-[21%] px-3 py-2.5 font-medium">{t('table.key')}</th>
                      <th className="w-[11%] px-3 py-2.5 font-medium">{t('table.decision')}</th>
                      <th className="w-[23%] px-3 py-2.5 font-medium">{t('table.source')}</th>
                      <th className="w-[23%] px-3 py-2.5 font-medium">{t('table.target')}</th>
                      <th className="px-3 py-2.5 font-medium">{t('table.reason')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((entry, index) => (
                      <tr
                        key={`${entry.key}-${index}`}
                        className="border-t border-[var(--border)] align-top hover:bg-[var(--surface-2)]"
                      >
                        <td className="truncate px-3 py-2 font-mono text-[11px]" title={entry.key}>
                          {entry.key}
                        </td>
                        <td className="px-3 py-2">
                          <DecisionBadge entry={entry} />
                        </td>
                        <td
                          className="break-all px-3 py-2 text-[var(--muted)]"
                          title={fullValue(entry.sourceValue)}
                        >
                          {formatValue(entry.sourceValue)}
                        </td>
                        <td className="break-all px-3 py-2" title={formatValue(entry.targetValue)}>
                          {formatValue(entry.targetValue)}
                        </td>
                        <td className="break-words px-3 py-2 text-[var(--muted)]">
                          {entry.reason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filtered.length === 0 && (
                  <div className="px-4 py-8 text-center text-xs text-[var(--muted)]">
                    {t('table.empty')}
                  </div>
                )}
              </div>
            </>
          )}

          {tab === 'filaments' && (
            <div className="overflow-auto rounded-sm border border-[var(--border)] scroll-thin">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead className="bg-[var(--surface-2)] font-mono text-[10px] uppercase tracking-wider text-[var(--muted)]">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">{t('filaments.source')}</th>
                    <th className="px-3 py-2.5 font-medium">{t('filaments.colour')}</th>
                    <th className="px-3 py-2.5 font-medium">{t('filaments.target')}</th>
                    <th className="px-3 py-2.5 font-medium">{t('filaments.preset')}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.filaments.map((filament) => (
                    <tr key={filament.sourceSlot} className="border-t border-[var(--border)]">
                      <td className="px-3 py-2.5">
                        <div className="font-medium">Slot {filament.sourceSlot}</div>
                        <div className="text-[10px] text-[var(--muted)]">{filament.sourceType}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <span
                            className="size-4 rounded-full border border-black/20"
                            style={{ backgroundColor: filament.sourceColor }}
                          />
                          <span className="font-mono text-[10px]">{filament.sourceColor}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">Slot {filament.targetSlot}</span>
                          {filament.merged && (
                            <span className="border border-[var(--orange)]/35 bg-[var(--orange-soft)] px-1.5 py-0.5 font-mono text-[9px] font-medium text-[var(--warning)]">
                              {t('filaments.merged')}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] text-[var(--muted)]">
                          <span
                            className="size-3 rounded-full border border-black/20"
                            style={{ backgroundColor: filament.targetColor }}
                          />
                          {filament.targetColor}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-[11px]">{filament.targetPreset}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'plates' && (
            <div className="grid gap-3 sm:grid-cols-2">
              {report.plates.map((plate) => (
                <div
                  key={plate.plate}
                  className="rounded-sm border border-[var(--border)] bg-[var(--surface-2)] p-4"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <Layers3 className="size-4 text-[var(--accent)]" />
                      {t('plates.plate', { number: plate.plate })}
                    </div>
                    <span
                      className={cn(
                        'border px-2 py-0.5 font-mono text-[10px] font-medium',
                        plate.fits ? 'badge-kept' : 'badge-dropped',
                      )}
                    >
                      {plate.fits ? t('plates.fits') : '!'}
                    </span>
                  </div>
                  <div className="mt-2 text-xs text-[var(--muted)]">
                    {t('plates.objects', { count: plate.objects })}
                    {plate.moved ? ` · ${t('plates.moved')}` : ''}
                  </div>
                  {plate.note && (
                    <p className="mt-2 text-[11px] leading-5 text-[var(--muted)]">{plate.note}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <FlashStudioGuide />
    </div>
  );
}
