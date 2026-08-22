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
    ['/', 'Keep research connected to its evidence.'],
    ['/repository', 'Search verified research.'],
    ['/import', 'Import and verify a thesis.'],
    ['/theses/smoke-detail', 'Route smoke thesis'],
    ['/related', 'Compare related studies.'],
    ['/analytics', 'Read patterns with source context.'],
    ['/pql', 'Query the archive with PQL.'],
    ['/evaluation', 'Measure retrieval before making claims.'],
    ['/settings', 'Local storage and backups.'],
    ['/route-that-does-not-exist', 'Page not found.'],
  ])('renders %s through App-owned BrowserRouter', async (route, heading) => {
    window.history.pushState({}, '', route);
    render(<App />);

    expect(await screen.findByRole('heading', { name: heading, level: 1 })).toBeInTheDocument();
  });
});
