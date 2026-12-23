import { useEffect, useMemo, useState } from 'react';

export type AppRoute =
  | { view: 'converter' }
  | { view: 'settings' }
  | {
      view: 'profiles';
      printerId?: string;
      nozzle?: string;
      profileId?: string;
      mode: 'list' | 'new' | 'edit';
    };

function decode(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseRoute(hash: string): AppRoute {
  const path = hash.replace(/^#\/?/, '');
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'settings') return { view: 'settings' };
  if (parts[0] !== 'profiles') return { view: 'converter' };
  const printerId = decode(parts[1]);
  const nozzle = decode(parts[2]);
  const tail = decode(parts[3]);
  if (!printerId || !nozzle) return { view: 'profiles', mode: 'list' };
  if (!tail) return { view: 'profiles', printerId, nozzle, mode: 'list' };
  if (tail === 'new') return { view: 'profiles', printerId, nozzle, mode: 'new' };
  return { view: 'profiles', printerId, nozzle, profileId: tail, mode: 'edit' };
}

export function useRoute(): AppRoute {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return useMemo(() => parseRoute(hash), [hash]);
}

export function navigate(path: string): void {
  window.location.hash = path;
}

export function converterPath(): string {
  return '#/';
}

export function settingsPath(): string {
  return '#/settings';
}

export function profilesPath(printerId?: string, nozzle?: string, profileId?: string): string {
  const parts = ['#', 'profiles'];
  if (printerId) parts.push(encodeURIComponent(printerId));
  if (printerId && nozzle) parts.push(encodeURIComponent(nozzle));
  if (printerId && nozzle && profileId) parts.push(encodeURIComponent(profileId));
  return parts.join('/');
}
