// @vitest-environment jsdom

import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AppShell from '../../src/client/components/AppShell.js';
import { api } from '../../src/client/lib/api.js';
import { demoSystemStatus } from '../../src/client/lib/demo.js';

function renderShell(pathname: string) {
  return render(
    <MemoryRouter initialEntries={[pathname]}>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="*" element={<h1>Route content</h1>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
  document.documentElement.style.colorScheme = '';
  document.documentElement.classList.remove('theme-transitioning');
  vi.spyOn(api, 'getSystemStatus').mockResolvedValue({
    ...demoSystemStatus,
    corpusKind: 'real',
    bindAddress: '127.0.0.1',
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
  document.documentElement.style.colorScheme = '';
  document.documentElement.classList.remove('theme-transitioning');
  document.body.style.overflow = '';
});

describe('application shell navigation', () => {
  it('shows the desktop navigation, local corpus status, and active route', async () => {
    renderShell('/repository');

    const navigation = screen.getByRole('navigation', { name: 'Primary navigation' });
    const repositoryLink = within(navigation).getByRole('link', { name: 'Repository' });
    const pqlLink = within(navigation).getByRole('link', { name: 'PQL' });

    expect(repositoryLink).toHaveClass('is-active');
    expect(repositoryLink).toHaveAttribute('aria-current', 'page');
    expect(pqlLink).not.toHaveClass('is-active');
    expect(screen.getByRole('link', { name: 'PACS home' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    expect(document.querySelectorAll('img.pacs-brand__logo')).toHaveLength(1);

    expect(await screen.findByText('Permitted corpus')).toBeInTheDocument();
    expect(screen.queryByText('Local desk')).not.toBeInTheDocument();
  });

  it('keeps thesis detail routes associated with Repository', async () => {
    renderShell('/theses/thesis-01');

    const repositoryLink = within(
      screen.getByRole('navigation', { name: 'Primary navigation' }),
    ).getByRole('link', { name: 'Repository' });

    expect(repositoryLink).toHaveClass('is-active');
    expect(repositoryLink).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByText('Permitted corpus')).toBeInTheDocument();
  });

  it('switches color themes and restores the locally saved choice', async () => {
    const user = userEvent.setup();
    const firstRender = renderShell('/');
    const darkModeButton = screen.getByRole('button', { name: 'Switch to dark mode' });

    expect(darkModeButton).toHaveAttribute('aria-pressed', 'false');
    await user.click(darkModeButton);

    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(window.localStorage.getItem('pacs-color-theme')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Switch to light mode' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    firstRender.unmount();
    delete document.documentElement.dataset.theme;
    document.documentElement.style.colorScheme = '';
    renderShell('/repository');

    expect(screen.getByRole('button', { name: 'Switch to light mode' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  });

  it('traps focus in the mobile drawer, closes with Escape, and returns focus', async () => {
    const user = userEvent.setup();
    renderShell('/analytics');
    const openButton = screen.getByRole('button', { name: 'Open navigation' });

    await user.click(openButton);
    const dialog = screen.getByRole('dialog', { name: 'PACS Research Desk' });
    const closeButton = within(dialog).getByRole('button', { name: 'Close navigation' });

    expect(within(dialog).getByText('Permitted corpus')).toBeInTheDocument();
    expect(within(dialog).queryByText('Local desk')).not.toBeInTheDocument();
    await waitFor(() => expect(closeButton).toHaveFocus());
    await user.tab({ shift: true });
    expect(within(dialog).getByRole('link', { name: 'Settings' })).toHaveFocus();
    await user.tab();
    expect(closeButton).toHaveFocus();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(openButton).toHaveFocus();
    expect(document.body.style.overflow).toBe('');
  });
});
