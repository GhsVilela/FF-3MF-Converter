import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { getDesktopBridge, type DesktopSettings } from '../lib/desktop';
import { useI18n } from '../lib/i18n';
import { cn } from '../lib/utils';

interface ToggleProps {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}

function SettingToggle({ checked, disabled = false, label, onChange }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'desktop-toggle focus-ring',
        checked && 'desktop-toggle-on',
        disabled && 'cursor-not-allowed opacity-45',
      )}
    >
      <span className="desktop-toggle-thumb" />
    </button>
  );
}

interface DesktopSettingsPageProps {
  platform: string;
  apiUrl: string;
}

export function DesktopSettingsPage({ platform, apiUrl }: DesktopSettingsPageProps) {
  const { t } = useI18n();
  const bridge = getDesktopBridge();
  const [settings, setSettings] = useState<DesktopSettings>();
  const [savingKey, setSavingKey] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!bridge) return;
    let active = true;
    void bridge
      .getSettings()
      .then((value) => {
        if (active) setSettings(value);
      })
      .catch(() => {
        if (active) setError(t('desktop.saveError'));
      });
    bridge.onSettingsChanged((value) => {
      if (active) setSettings(value);
    });
    return () => {
      active = false;
    };
  }, [bridge, t]);

  const update = async (key: keyof DesktopSettings, patch: Partial<DesktopSettings>) => {
    if (!bridge || !settings) return;
    setSavingKey(key);
    setError(undefined);
    try {
      const next = await bridge.updateSettings(patch);
      setSettings(next);
    } catch {
      setError(t('desktop.saveError'));
    } finally {
      setSavingKey(undefined);
    }
  };

  if (!settings) {
    return (
      <div className="mx-auto flex max-w-3xl items-center gap-2 py-16 text-xs text-[var(--muted)]">
        <Loader2 className="size-4 animate-spin" />
        {t('common.loading')}
      </div>
    );
  }

  const hiddenDisabled = !settings.launchAtLogin || !settings.minimizeToTray;
  const endpoint = apiUrl || 'http://127.0.0.1:8080';

  return (
    <div className="rise mx-auto max-w-3xl space-y-5">
      <div>
        <div className="mono-label text-[var(--accent)]">{t('desktop.settingsKicker')}</div>
        <h1 className="mt-2 text-2xl font-semibold tracking-[-0.02em]">
          {t('desktop.settingsTitle')}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
          {t('desktop.settingsSubtitle')}
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 border border-[var(--danger)]/35 bg-[color-mix(in_srgb,var(--danger)_9%,transparent)] px-4 py-3 text-xs text-[var(--danger)]">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <section className="surface overflow-hidden">
        <div className="h-[2px] bg-[var(--accent)]" />
        <div className="border-b border-[var(--border)] px-5 py-3">
          <span className="mono-label text-[var(--accent)]">{t('desktop.startupSection')}</span>
        </div>
        <div className="divide-y divide-[var(--border)]">
          <div className="desktop-setting-row">
            <div className="min-w-0">
              <div className="text-sm font-medium">{t('desktop.launchAtLoginTitle')}</div>
              <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
                {t('desktop.launchAtLoginHelp')}
              </p>
              <p className="mt-2 text-[10px] leading-4 text-[var(--muted)]">
                {t('desktop.portableNote')}
              </p>
              {platform === 'darwin' && (
                <p className="mt-1 text-[10px] leading-4 text-[var(--muted)]">
                  {t('desktop.macLoginNote')}
                </p>
              )}
            </div>
            <SettingToggle
              checked={settings.launchAtLogin}
              disabled={savingKey === 'launchAtLogin'}
              label={t('desktop.launchAtLoginTitle')}
              onChange={(checked) => void update('launchAtLogin', { launchAtLogin: checked })}
            />
          </div>
          <div className="desktop-setting-row">
            <div className="min-w-0">
              <div className="text-sm font-medium">{t('desktop.startHiddenTitle')}</div>
              <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
                {hiddenDisabled ? t('desktop.startHiddenDisabled') : t('desktop.startHiddenHelp')}
              </p>
            </div>
            <SettingToggle
              checked={settings.startHiddenAtLogin && !hiddenDisabled}
              disabled={hiddenDisabled || savingKey === 'startHiddenAtLogin'}
              label={t('desktop.startHiddenTitle')}
              onChange={(checked) =>
                void update('startHiddenAtLogin', { startHiddenAtLogin: checked })
              }
            />
          </div>
        </div>
      </section>

      <section className="surface overflow-hidden">
        <div className="h-[2px] bg-[var(--orange)]" />
        <div className="border-b border-[var(--border)] px-5 py-3">
          <span className="mono-label text-[var(--orange)]">{t('desktop.traySection')}</span>
        </div>
        <div className="desktop-setting-row">
          <div className="min-w-0">
            <div className="text-sm font-medium">{t('desktop.trayTitle')}</div>
            <p className="mt-1 text-xs leading-5 text-[var(--muted)]">{t('desktop.trayHelp')}</p>
          </div>
          <SettingToggle
            checked={settings.minimizeToTray}
            disabled={savingKey === 'minimizeToTray'}
            label={t('desktop.trayTitle')}
            onChange={(checked) => void update('minimizeToTray', { minimizeToTray: checked })}
          />
        </div>
      </section>

      <section className="surface overflow-hidden">
        <div className="border-b border-[var(--border)] px-5 py-3">
          <span className="mono-label text-[var(--muted)]">{t('desktop.engineSection')}</span>
        </div>
        <div className="space-y-3 px-5 py-4">
          <p className="text-xs leading-5 text-[var(--muted)]">{t('desktop.engineHelp')}</p>
          <div className="flex flex-wrap items-center justify-between gap-3 border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5">
            <div>
              <div className="mono-label text-[var(--muted)]">{t('desktop.engineEndpoint')}</div>
              <div className="mt-1 font-mono text-xs">{endpoint}</div>
            </div>
            <div className="inline-flex items-center gap-2 font-mono text-[10px] text-[var(--muted)]">
              <span className="desktop-status-dot" aria-hidden="true" />
              {t('desktop.engineReady')}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
