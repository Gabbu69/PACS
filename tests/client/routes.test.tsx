// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/client/App.js';

function jsonResponse(data: unknown): Response {
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/v1/system/status')) {
        return jsonResponse({
          app: { name: 'PACS Research Desk', version: '1.0.0', host: '127.0.0.1' },
          sqlite: { fts5: true },
          corpus: { revision: 0 },
          warehouse: { latestSourceRevision: null, stale: true },
          offlineRuntime: true,
        });
      }
      if (url.includes('/api/v1/theses/smoke-detail')) {
        return jsonResponse({
          id: 'smoke-detail',
          title: 'Route smoke thesis',
          status: 'draft',
          reviewState: 'needs_review',
          corpusKind: 'synthetic',
          revision: 1,
          authorNames: [],
          keywords: [],
          sections: [],
          sourceFile: null,
          createdAt: '2026-08-20T00:00:00.000Z',
          updatedAt: '2026-08-20T00:00:00.000Z',
        });
      }
      if (url.includes('/api/v1/theses')) return jsonResponse({ items: [] });
      if (url.includes('/api/v1/dashboard')) {
        return jsonResponse({ counts: {}, recent: [], corpusRevision: 0, warehouseStale: true });
      }
      if (url.includes('/api/v1/analytics')) {
        return jsonResponse({ snapshot: null, countsByYear: [], topTerms: [] });
      }
      if (url.includes('/api/v1/continuity')) return jsonResponse({ items: [] });
      if (url.includes('/api/v1/settings')) {
        return jsonResponse({
          displayName: 'PACS Research Desk',
          defaultPageSize: 20,
          corpusMode: 'all',
        });
      }
      if (url.includes('/api/v1/backups')) return jsonResponse({ items: [] });
      return jsonResponse({});
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.pushState({}, '', '/');
});

describe('client route rendering', () => {
  it.each([
    ['/', 'The archive remembers what research can continue.'],
    ['/repository', 'Find the source, not just the title.'],
    ['/import', 'Copy first. Interpret carefully. Verify before use.'],
    ['/theses/smoke-detail', 'Route smoke thesis'],
    ['/related', 'Similarity opens a trail. Evidence decides where it leads.'],
    ['/analytics', 'Patterns become useful when their lineage remains visible.'],
    ['/pql', 'Write a research question the system can explain.'],
    ['/settings', 'Keep the desk private, portable, and recoverable.'],
    ['/route-that-does-not-exist', 'This desk drawer has no matching folio.'],
  ])('renders %s through App-owned BrowserRouter', async (route, heading) => {
    window.history.pushState({}, '', route);
    render(<App />);

    expect(await screen.findByRole('heading', { name: heading, level: 1 })).toBeInTheDocument();
  });
});
