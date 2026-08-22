import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { flushSync } from 'react-dom';
import {
  BarChart3,
  Braces,
  ClipboardCheck,
  FileUp,
  Home,
  Menu,
  Moon,
  Network,
  Search,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { api } from '../lib/api';
import { demoSystemStatus } from '../lib/demo';
import {
  applyColorTheme,
  currentColorTheme,
  saveColorTheme,
  type ColorTheme,
} from '../lib/theme';
import { useRemoteData } from '../hooks/useRemoteData';
import { cx, DataMarker } from './ui';
import pacsDocumentMark from '../assets/pacs-document-mark.png';

interface NavigationItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

const primaryNavigation: readonly NavigationItem[] = [
  { to: '/repository', label: 'Repository', icon: Search },
  { to: '/import', label: 'Import', icon: FileUp },
  { to: '/related', label: 'Compare', icon: Network },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/evaluation', label: 'Evaluate', icon: ClipboardCheck },
  { to: '/pql', label: 'PQL', icon: Braces },
];

const drawerNavigation: readonly NavigationItem[] = [
  { to: '/', label: 'Home', icon: Home, end: true },
  ...primaryNavigation,
  { to: '/settings', label: 'Settings', icon: Settings },
];

function routeIsActive(pathname: string, item: NavigationItem): boolean {
  if (item.end) return pathname === item.to;
  if (item.to === '/repository' && pathname.startsWith('/theses/')) return true;
  return pathname.startsWith(item.to);
}

function NavigationLinks({
  items,
  pathname,
  className,
  linkClassName,
  label,
  onNavigate,
}: {
  items: readonly NavigationItem[];
  pathname: string;
  className: string;
  linkClassName: string;
  label: string;
  onNavigate?: () => void;
}) {
  return (
    <nav className={className} aria-label={label}>
      {items.map((item) => {
        const Icon = item.icon;
        const active = routeIsActive(pathname, item);
        return (
          <Link
            key={item.to}
            to={item.to}
            aria-current={active ? 'page' : undefined}
            onClick={onNavigate}
            className={cx(linkClassName, active && 'is-active')}
          >
            <Icon aria-hidden="true" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export default function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState<ColorTheme>(() => currentColorTheme());
  const [themeChanging, setThemeChanging] = useState(false);
  const location = useLocation();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const themeCleanupTimerRef = useRef<number | undefined>(undefined);
  const status = useRemoteData({
    load: api.getSystemStatus,
    demo: demoSystemStatus,
    isEmpty: () => false,
  });

  useLayoutEffect(() => {
    applyColorTheme(theme);
  }, [theme]);

  useEffect(() => {
    const routeTitle = location.pathname === '/'
      ? 'Research Desk'
      : location.pathname.startsWith('/theses/')
        ? 'Thesis Record'
        : ({
            '/repository': 'Repository',
            '/import': 'Import and Verification',
            '/related': 'Related Studies',
            '/analytics': 'Analytics and Continuity',
            '/evaluation': 'Offline Evaluation',
            '/pql': 'PQL Workbench',
            '/settings': 'Settings and Backup',
          } as Record<string, string>)[location.pathname] ?? 'Page Not Found';
    document.title = `${routeTitle} · PACS`;
    requestAnimationFrame(() => mainRef.current?.focus({ preventScroll: true }));
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const menuButton = menuButtonRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = drawerRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      menuButton?.focus();
    };
  }, [menuOpen]);

  useEffect(
    () => () => {
      if (themeCleanupTimerRef.current !== undefined) {
        window.clearTimeout(themeCleanupTimerRef.current);
      }
      document.documentElement.classList.remove('theme-transitioning');
    },
    [],
  );

  const handleThemeToggle = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (themeChanging) return;

    const nextTheme: ColorTheme = theme === 'dark' ? 'light' : 'dark';
    const root = document.documentElement;
    const buttonBounds = event.currentTarget.getBoundingClientRect();
    const originX = event.detail > 0 ? event.clientX : buttonBounds.left + buttonBounds.width / 2;
    const originY = event.detail > 0 ? event.clientY : buttonBounds.top + buttonBounds.height / 2;
    root.style.setProperty('--theme-x', `${originX}px`);
    root.style.setProperty('--theme-y', `${originY}px`);
    root.classList.add('theme-transitioning');
    setThemeChanging(true);

    const commitTheme = () => {
      applyColorTheme(nextTheme);
      saveColorTheme(nextTheme);
      flushSync(() => setTheme(nextTheme));
    };
    const finishTransition = () => {
      root.classList.remove('theme-transitioning');
      setThemeChanging(false);
    };
    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const viewTransitionDocument = document as Document & {
      startViewTransition?: (update: () => void) => { finished: Promise<void> };
    };

    if (!reducedMotion && viewTransitionDocument.startViewTransition) {
      const transition = viewTransitionDocument.startViewTransition(commitTheme);
      void transition.finished.finally(finishTransition);
      return;
    }

    commitTheme();
    themeCleanupTimerRef.current = window.setTimeout(
      finishTransition,
      reducedMotion ? 0 : 240,
    );
  };

  const corpusKind = status.data?.corpusKind ?? 'unknown';
  const closeMenu = () => setMenuOpen(false);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <header className="app-topbar">
        <div className="app-topbar__inner">
          <NavLink
            to="/"
            end
            aria-label="PACS home"
            aria-current={location.pathname === '/' ? 'page' : undefined}
            className={cx('pacs-brand', location.pathname === '/' && 'is-active')}
          >
            <span className="pacs-brand__mark" aria-hidden="true">
              <img className="pacs-brand__logo" src={pacsDocumentMark} alt="" />
            </span>
            <span className="pacs-brand__copy">
              <strong>PACS</strong>
              <small>Research Desk</small>
            </span>
          </NavLink>

          <NavigationLinks
            items={primaryNavigation}
            pathname={location.pathname}
            className="top-navigation"
            linkClassName="top-navigation__link"
            label="Primary navigation"
          />

          <div className="app-topbar__utilities">
            <span className="topbar-corpus-marker">
              <DataMarker kind={corpusKind} compact />
            </span>

            <button
              className="theme-toggle"
              type="button"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              aria-pressed={theme === 'dark'}
              disabled={themeChanging}
              onClick={handleThemeToggle}
            >
              <span className="theme-toggle__orbit" aria-hidden="true">
                <Moon className="theme-toggle__icon theme-toggle__moon" />
                <Sun className="theme-toggle__icon theme-toggle__sun" />
              </span>
            </button>

            <NavLink
              to="/settings"
              aria-label="Settings"
              aria-current={location.pathname.startsWith('/settings') ? 'page' : undefined}
              className={cx(
                'topbar-settings',
                location.pathname.startsWith('/settings') && 'is-active',
              )}
            >
              <Settings aria-hidden="true" />
              <span>Settings</span>
            </NavLink>

            <button
              ref={menuButtonRef}
              className="icon-button mobile-navigation-toggle"
              type="button"
              aria-label="Open navigation"
              aria-expanded={menuOpen}
              aria-controls="mobile-navigation"
              onClick={() => setMenuOpen(true)}
            >
              <Menu aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {menuOpen ? (
        <div className="mobile-drawer-layer" role="presentation">
          <button
            className="drawer-scrim"
            type="button"
            tabIndex={-1}
            aria-label="Close navigation"
            onClick={closeMenu}
          />
          <aside
            ref={drawerRef}
            className="mobile-drawer"
            id="mobile-navigation"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mobile-navigation-title"
          >
            <div className="mobile-drawer__header">
              <div className="mobile-drawer__brand">
                <span className="pacs-brand__mark" aria-hidden="true">
                  <img className="pacs-brand__logo" src={pacsDocumentMark} alt="" />
                </span>
                <div>
                  <strong id="mobile-navigation-title">PACS Research Desk</strong>
                  <span>Private local research workspace</span>
                </div>
              </div>
              <button
                ref={closeButtonRef}
                className="icon-button mobile-drawer__close"
                type="button"
                aria-label="Close navigation"
                onClick={closeMenu}
              >
                <X aria-hidden="true" />
              </button>
            </div>

            <NavigationLinks
              items={drawerNavigation}
              pathname={location.pathname}
              className="drawer-navigation"
              linkClassName="drawer-navigation__link"
              label="Mobile navigation"
              onNavigate={closeMenu}
            />

            <div className="mobile-drawer__status">
              <DataMarker kind={corpusKind} compact />
            </div>
          </aside>
        </div>
      ) : null}

      <div className="workspace-frame">
        <main ref={mainRef} className="main-content" id="main-content" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="app-footer">
          <span>PACS · Platform for Academic Continuity and Search</span>
          <span>Research evidence supports, but does not replace, human academic judgment.</span>
        </footer>
      </div>
    </div>
  );
}
