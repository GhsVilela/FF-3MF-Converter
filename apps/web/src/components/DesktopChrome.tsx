import {
  FileUp,
  Languages,
  LockKeyhole,
  Moon,
  Settings2,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { navigate, profilesPath, settingsPath, type AppRoute } from '../lib/router';
import { cn } from '../lib/utils';
import { BrandMark } from './BrandMark';

function endpointLabel(apiUrl: string): string {
  if (!apiUrl) return '127.0.0.1:8080';
  try {
    return new URL(apiUrl).host;
  } catch {
    return apiUrl.replace(/^https?:\/\//, '');
  }
}

function platformLabel(platform: string): string {
  switch (platform) {
    case 'win32':
      return 'Windows';
    case 'darwin':
      return 'macOS';
    case 'linux':
      return 'Linux';
    default:
      return platform || 'Desktop';
  }
}

interface DesktopTitleBarProps {
  theme: 'dark' | 'light';
  route: AppRoute;
  onOpenFile: () => void;
  onToggleTheme: () => void;
  onToggleLanguage: () => void;
}

export function DesktopTitleBar({
  theme,
  route,
  onOpenFile,
  onToggleTheme,
  onToggleLanguage,
}: DesktopTitleBarProps) {
  const { t, language } = useI18n();
  const routeTitle =
    route.view === 'profiles'
      ? t('desktop.profiles')
      : route.view === 'settings'
        ? t('desktop.settings')
        : t('desktop.converter');

  return (
    <header className="desktop-titlebar">
      <div className="desktop-titlebar-brand">
        <BrandMark className="size-5 shrink-0 rounded-[2px]" />
        <span className="truncate text-xs font-semibold tracking-[0.01em]">
          {t('desktop.appName')}
        </span>
        <span className="desktop-titlebar-badge">{t('desktop.badge')}</span>
      </div>
      <div className="desktop-titlebar-route">{routeTitle}</div>
      <div className="desktop-titlebar-actions">
        <button
          type="button"
          onClick={onOpenFile}
          className="desktop-toolbar-button desktop-toolbar-primary focus-ring"
          title={`${t('desktop.openProject')} (Ctrl+O)`}
        >
          <FileUp className="size-3.5" />
          <span>{t('desktop.openProject')}</span>
        </button>
        <button
          type="button"
          onClick={onToggleLanguage}
          className="desktop-toolbar-button focus-ring"
          aria-label={t('language.toggle')}
          title={t('language.toggle')}
        >
          <Languages className="size-3.5" />
          <span className="font-mono text-[10px] tracking-wider">
            {language === 'en' ? 'PT-BR' : 'EN'}
          </span>
        </button>
        <button
          type="button"
          onClick={onToggleTheme}
          className="desktop-toolbar-button focus-ring"
          aria-label={t('theme.toggle')}
          title={t('theme.toggle')}
        >
          {theme === 'dark' ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
        </button>
      </div>
    </header>
  );
}

interface DesktopSidebarProps {
  route: AppRoute;
  platform: string;
  apiUrl: string;
}

export function DesktopSidebar({ route, platform, apiUrl }: DesktopSidebarProps) {
  const { t } = useI18n();
  const onConverter = route.view === 'converter';
  const onProfiles = route.view === 'profiles';
  const onSettings = route.view === 'settings';

  return (
    <aside className="desktop-sidebar">
      <nav className="desktop-nav" aria-label={t('desktop.navigation')}>
        <div className="desktop-sidebar-label">{t('desktop.workspace')}</div>
        <button
          type="button"
          onClick={() => navigate('#/')}
          className={cn('desktop-nav-item focus-ring', onConverter && 'active')}
          aria-current={onConverter ? 'page' : undefined}
        >
          <span className="desktop-nav-icon">
            <FileUp className="size-4" />
          </span>
          <span className="min-w-0">
            <span className="desktop-nav-title">{t('desktop.converter')}</span>
            <span className="desktop-nav-desc">{t('desktop.converterHelp')}</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => navigate(profilesPath())}
          className={cn('desktop-nav-item focus-ring', onProfiles && 'active')}
          aria-current={onProfiles ? 'page' : undefined}
        >
          <span className="desktop-nav-icon">
            <Settings2 className="size-4" />
          </span>
          <span className="min-w-0">
            <span className="desktop-nav-title">{t('desktop.profiles')}</span>
            <span className="desktop-nav-desc">{t('desktop.profilesHelp')}</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => navigate(settingsPath())}
          className={cn('desktop-nav-item focus-ring', onSettings && 'active')}
          aria-current={onSettings ? 'page' : undefined}
        >
          <span className="desktop-nav-icon">
            <SlidersHorizontal className="size-4" />
          </span>
          <span className="min-w-0">
            <span className="desktop-nav-title">{t('desktop.settings')}</span>
            <span className="desktop-nav-desc">{t('desktop.settingsHelp')}</span>
          </span>
        </button>
      </nav>

      <div className="desktop-engine-card">
        <div className="desktop-sidebar-label m-0">{t('desktop.localEngine')}</div>
        <div className="flex items-center gap-2 text-xs font-medium">
          <span className="desktop-status-dot" aria-hidden="true" />
          {t('desktop.running')}
        </div>
        <div className="font-mono text-[10px] leading-4 text-[var(--muted)]">
          {endpointLabel(apiUrl)}
        </div>
        <div className="flex items-start gap-1.5 border-t border-[var(--border)] pt-2 text-[10px] leading-4 text-[var(--muted)]">
          <LockKeyhole className="mt-0.5 size-3 shrink-0 text-[var(--success)]" />
          <span>{t('desktop.staysLocal')}</span>
        </div>
        <div className="font-mono text-[9px] tracking-wider text-[var(--muted)]">
          {platformLabel(platform).toUpperCase()}
        </div>
      </div>
    </aside>
  );
}

interface DesktopStatusBarProps {
  platform: string;
  version: string;
  apiUrl: string;
}

export function DesktopStatusBar({ platform, version, apiUrl }: DesktopStatusBarProps) {
  const { t } = useI18n();

  return (
    <footer className="desktop-statusbar">
      <span className="inline-flex items-center gap-1.5">
        <span className="desktop-status-dot" aria-hidden="true" />
        {t('desktop.statusOnline')}
      </span>
      <span className="hidden sm:inline">{endpointLabel(apiUrl)}</span>
      <span className="ml-auto">
        {platformLabel(platform)} · {t('desktop.version', { version })}
      </span>
    </footer>
  );
}
