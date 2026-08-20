import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  BarChart3,
  BookOpenText,
  Boxes,
  Braces,
  FileUp,
  Menu,
  Network,
  Search,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { api } from '../lib/api';
import { demoSystemStatus } from '../lib/demo';
import { useRemoteData } from '../hooks/useRemoteData';
import { cx, DataMarker } from './ui';

interface NavigationItem {
  to: string;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  end?: boolean;
}

const navigation: readonly NavigationItem[] = [
  { to: '/', label: 'Desk overview', shortLabel: 'Overview', icon: BookOpenText, end: true },
  { to: '/repository', label: 'Repository & search', shortLabel: 'Repository', icon: Search },
  { to: '/import', label: 'Import & verification', shortLabel: 'Import', icon: FileUp },
  { to: '/related', label: 'Related & compare', shortLabel: 'Related', icon: Network },
  { to: '/analytics', label: 'Analytics & continuity', shortLabel: 'Analytics', icon: BarChart3 },
  { to: '/pql', label: 'PQL workbench', shortLabel: 'PQL', icon: Braces },
  { to: '/settings', label: 'Settings & backup', shortLabel: 'Settings', icon: Settings },
];

export default function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const firstNavRef = useRef<HTMLAnchorElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const status = useRemoteData({
    load: api.getSystemStatus,
    demo: demoSystemStatus,
    isEmpty: () => false,
  });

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

  const activeItem = location.pathname.startsWith('/theses/')
    ? navigation[1]
    : navigation.find((item) =>
        item.end ? location.pathname === item.to : location.pathname.startsWith(item.to),
      ) ?? navigation[0];

  const corpusKind = status.data?.corpusKind ?? 'unknown';
  const ready = status.data?.status === 'ready';

  const navContent = (
    <>
      <div className="brand-lockup">
        <div className="brand-lockup__mark" aria-hidden="true">
          <Archive />
          <span>P</span>
        </div>
        <div>
          <strong>PACS</strong>
          <span>Research Desk</span>
        </div>
      </div>

      <div className="archive-docket" aria-label="Archive identity">
        <span>PLATFORM FOR</span>
        <strong>Academic Continuity</strong>
        <small>Local evidence desk · File RD-01</small>
      </div>

      <nav className="primary-nav" aria-label="Primary navigation">
        <p className="primary-nav__label">Desk sections</p>
        {navigation.map((item, index) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              ref={index === 0 ? firstNavRef : undefined}
              onClick={() => setMenuOpen(false)}
              className={({ isActive }) => cx('primary-nav__link', isActive && 'is-active')}
            >
              <Icon aria-hidden="true" />
              <span>{item.label}</span>
              <i aria-hidden="true" />
            </NavLink>
          );
        })}
      </nav>

      <div className="sidebar-foot">
        <DataMarker kind={corpusKind} compact />
        <div className="local-status">
          <span className={cx('local-status__dot', ready && 'is-ready')} aria-hidden="true" />
          <div>
            <strong>{ready ? 'Local desk ready' : 'Preview mode'}</strong>
            <span>{status.data?.bindAddress ?? '127.0.0.1'} · no cloud runtime</span>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <aside className="desktop-sidebar">{navContent}</aside>

      <header className="mobile-header">
        <button
          ref={menuButtonRef}
          className="icon-button"
          type="button"
          aria-label="Open navigation"
          aria-expanded={menuOpen}
          aria-controls="mobile-navigation"
          onClick={() => setMenuOpen(true)}
        >
          <Menu aria-hidden="true" />
        </button>
        <div className="mobile-header__title">
          <span>{activeItem.shortLabel}</span>
          <strong>PACS Research Desk</strong>
        </div>
        <span className={cx('mobile-ready-dot', ready && 'is-ready')} title="Local service status" />
      </header>

      {menuOpen ? (
        <div className="mobile-drawer-layer" role="presentation">
          <button
            className="drawer-scrim"
            type="button"
            aria-label="Close navigation"
            onClick={() => setMenuOpen(false)}
          />
          <aside
            ref={drawerRef}
            className="mobile-drawer"
            id="mobile-navigation"
            role="dialog"
            aria-modal="true"
            aria-label="PACS navigation"
          >
            <button
              ref={closeButtonRef}
              className="icon-button mobile-drawer__close"
              type="button"
              aria-label="Close navigation"
              onClick={() => setMenuOpen(false)}
            >
              <X aria-hidden="true" />
            </button>
            {navContent}
          </aside>
        </div>
      ) : null}

      <div className="workspace-frame">
        <div className="desk-masthead">
          <div className="desk-masthead__trail">
            <Boxes aria-hidden="true" />
            <span>Research Desk</span>
            <i>/</i>
            <strong>{activeItem.shortLabel}</strong>
          </div>
          <div className="desk-masthead__trust">
            <ShieldCheck aria-hidden="true" />
            <span>Source-led · offline-first · human-reviewed</span>
          </div>
        </div>
        <main className="main-content" id="main-content" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="app-footer">
          <span>PACS · Platform for Academic Continuity and Search</span>
          <span>Evidence supports review; it does not replace academic judgment.</span>
        </footer>
      </div>
    </div>
  );
}
