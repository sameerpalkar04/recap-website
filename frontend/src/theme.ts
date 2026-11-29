import { useCallback, useEffect, useSyncExternalStore } from 'react';

/**
 * Light / dark / system theme. index.html applies the saved choice before the
 * first paint (no flash); this module keeps it in sync afterwards.
 */

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'afterword:theme';
const THEME_COLORS: Record<ResolvedTheme, string> = { light: '#f6f7f9', dark: '#09090b' };
const listeners = new Set<() => void>();

function readPreference(): ThemePreference {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

let preference: ThemePreference = typeof window === 'undefined' ? 'system' : readPreference();

const systemQuery = () => window.matchMedia('(prefers-color-scheme: light)');

export function resolveTheme(pref: ThemePreference): ResolvedTheme {
  if (pref !== 'system') return pref;
  return systemQuery().matches ? 'light' : 'dark';
}

function applyTheme() {
  const resolved = resolveTheme(preference);
  document.documentElement.dataset.theme = resolved;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[resolved]);
}

function emit() {
  applyTheme();
  listeners.forEach((listener) => listener());
}

export function setThemePreference(next: ThemePreference) {
  preference = next;
  try {
    if (next === 'system') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, next);
  } catch { /* storage unavailable: the choice lasts for this visit */ }
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTheme() {
  const pref = useSyncExternalStore(subscribe, () => preference, () => 'system' as ThemePreference);

  // Follow the operating system while the preference is "system".
  useEffect(() => {
    const query = systemQuery();
    const onChange = () => { if (preference === 'system') emit(); };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const setPreference = useCallback((next: ThemePreference) => setThemePreference(next), []);
  return { preference: pref, resolved: resolveTheme(pref), setPreference };
}
