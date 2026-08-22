export type ColorTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'pacs-color-theme';

const THEME_COLORS: Record<ColorTheme, string> = {
  light: '#f4f6f8',
  dark: '#0c1418',
};

function isColorTheme(value: string | null): value is ColorTheme {
  return value === 'light' || value === 'dark';
}

export function resolveColorTheme(): ColorTheme {
  if (typeof window === 'undefined') return 'light';

  try {
    const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isColorTheme(storedTheme)) return storedTheme;
  } catch {
    // Storage can be unavailable in privacy-restricted browser contexts.
  }

  return typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function currentColorTheme(): ColorTheme {
  if (typeof document === 'undefined') return 'light';
  const appliedTheme = document.documentElement.dataset.theme ?? null;
  return isColorTheme(appliedTheme) ? appliedTheme : resolveColorTheme();
}

export function applyColorTheme(theme: ColorTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  document
    .querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    ?.setAttribute('content', THEME_COLORS[theme]);
}

export function saveColorTheme(theme: ColorTheme): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // The active theme still works for the current session without persistence.
  }
}

export function initializeColorTheme(): ColorTheme {
  const theme = resolveColorTheme();
  applyColorTheme(theme);
  return theme;
}
