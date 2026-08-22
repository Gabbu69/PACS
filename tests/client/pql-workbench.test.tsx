// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PqlWorkbenchPage from '../../src/client/pages/PqlWorkbenchPage.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PQL workbench evidence boundaries', () => {
  it('allows Tab and Shift+Tab to leave the editor', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: { items: [] } }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/pql']}>
        <PqlWorkbenchPage />
      </MemoryRouter>,
    );
    const editor = screen.getByRole('textbox', { name: 'PQL query' });
    editor.focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Run through interpreter' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(editor).toHaveFocus();
  });

  it('renders a real 4xx diagnostic and never substitutes synthetic result rows', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 'PQL_RELEVANCE',
              message: 'Relevance sorting requires TEXT MATCHES evidence.',
              location: { line: 4, column: 9 },
            },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/pql']}>
        <PqlWorkbenchPage />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: 'Run through interpreter' }));

    expect(await screen.findByText('PQL_RELEVANCE')).toBeInTheDocument();
    expect(screen.getByText('Relevance sorting requires TEXT MATCHES evidence.')).toBeInTheDocument();
    expect(screen.getByText('line 4, column 9')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Query stopped before execution' })).toBeInTheDocument();
    expect(
      screen.getByText(/No synthetic or real result rows were substituted/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Synthetic pipeline illustration')).not.toBeInTheDocument();
  });

  it('labels synthetic preview output only for a status-zero network failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('connection refused'))));
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/pql']}>
        <PqlWorkbenchPage />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: 'Run through interpreter' }));

    expect(await screen.findByText('Synthetic pipeline illustration')).toBeInTheDocument();
    expect(screen.getByText(/your query was not executed/i)).toBeInTheDocument();
    expect(screen.getByText('2 research records')).toBeInTheDocument();
  });
});
