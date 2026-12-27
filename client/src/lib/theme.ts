export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'color-scheme';

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function getStoredTheme(): ResolvedTheme | null {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

export function getResolvedTheme(): ResolvedTheme {
  return getStoredTheme() ?? getSystemTheme();
}

export function applyThemeMeta(stored: ResolvedTheme | null, resolved: ResolvedTheme): void {
  const meta = document.querySelector('meta[name="color-scheme"]') as HTMLMetaElement | null;
  if (meta) {
    meta.content = stored ?? 'light dark';
  }
  if (stored) {
    document.documentElement.dataset.theme = stored;
  } else {
    delete document.documentElement.dataset.theme;
  }
  const themeColorMeta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
  if (themeColorMeta) {
    themeColorMeta.content = resolved === 'dark' ? '#0B0F17' : '#F4F7FA';
  }
}

export function toggleTheme(): ResolvedTheme {
  const current = getResolvedTheme();
  const target: ResolvedTheme = current === 'dark' ? 'light' : 'dark';
  const system = getSystemTheme();

  // Follow Modern Web Guidance two-state toggle rules:
  // If target differs from system preference, persist literally; else remove to follow system again.
  let stored: ResolvedTheme | null = null;
  try {
    if (target !== system) {
      localStorage.setItem(STORAGE_KEY, target);
      stored = target;
    } else {
      localStorage.removeItem(STORAGE_KEY);
      stored = null;
    }
  } catch {
    stored = target;
  }

  applyThemeMeta(stored, target);
  return target;
}

export function subscribeThemeChanges(onChange: (resolved: ResolvedTheme) => void): () => void {
  const mql = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const sync = () => {
    const stored = getStoredTheme();
    const resolved = stored ?? getSystemTheme();
    applyThemeMeta(stored, resolved);
    onChange(resolved);
  };

  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY || e.key === null) sync();
  };

  mql?.addEventListener('change', sync);
  window.addEventListener('storage', onStorage);
  sync();

  return () => {
    mql?.removeEventListener('change', sync);
    window.removeEventListener('storage', onStorage);
  };
}
