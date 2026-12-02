import { AlertTriangle } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
      role="presentation"
    >
      <section
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        className="w-full max-w-md border border-[var(--border-strong)] bg-[var(--surface)] shadow-2xl"
      >
        <div className="flex items-start gap-3 border-b border-[var(--border)] p-5">
          <div className="grid size-9 shrink-0 place-items-center border border-[var(--danger)]/35 bg-[color-mix(in_srgb,var(--danger)_10%,transparent)] text-[var(--danger)]">
            <AlertTriangle className="size-4" />
          </div>
          <div>
            <h2 id="confirm-title" className="text-sm font-semibold">
              {title}
            </h2>
            <p id="confirm-message" className="mt-1 text-xs leading-5 text-[var(--muted)]">
              {message}
            </p>
          </div>
        </div>
        <div className="flex justify-end gap-2 p-4">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="focus-ring border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs font-medium transition hover:border-[var(--border-strong)] disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={
              danger
                ? 'focus-ring inline-flex items-center gap-2 border border-[var(--danger)]/35 bg-[color-mix(in_srgb,var(--danger)_12%,var(--surface))] px-3 py-2 text-xs font-semibold text-[var(--danger)] transition hover:bg-[color-mix(in_srgb,var(--danger)_18%,var(--surface))] disabled:opacity-50'
                : 'focus-ring inline-flex items-center gap-2 bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[var(--accent-strong)] disabled:opacity-50'
            }
          >
            {confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}
