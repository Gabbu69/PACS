// @vitest-environment jsdom

import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DashboardPage from '../../src/client/pages/DashboardPage.js';

function jsonResponse(data: unknown): Response {
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('human-centered dashboard', () => {
  it('maps live local corpus data into the hero and evidence workflow board', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          corpusKind: 'synthetic',
          totalTheses: 7,
          verifiedTheses: 5,
          needsReview: 2,
          searchablePages: 86,
          reviewQueue: [
            {
              id: 'review-1',
              title: 'Barangay Records Review',
              authorNames: ['A. Curator'],
              year: 2025,
              reviewState: 'needs_review',
            },
            {
              id: 'review-2',
              title: 'Local Crop Evidence',
              authorNames: ['B. Reviewer'],
              year: 2024,
              reviewState: 'needs_review',
            },
          ],
          recentTheses: [
            {
              id: 'recent-1',
              title: 'Offline Research Archive',
              authorNames: ['C. Scholar'],
              program: 'BS Computer Science',
              year: 2026,
              reviewState: 'verified',
            },
          ],
          continuitySignals: [
            {
              id: 'signal-1',
              label: 'Repeated connectivity limitation',
              detail: 'Two verified records describe interrupted connectivity during evaluation.',
              evidence: [{ thesisId: 'a' }, { thesisId: 'b' }],
            },
          ],
          revisions: {
            corpus: 14,
            search: 14,
            mining: 13,
            warehouse: 13,
            searchState: 'current',
            miningState: 'stale',
            warehouseState: 'stale',
          },
        }),
      ),
    );

    const { container } = render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', {
        name: 'Keep research connected to its evidence.',
        level: 1,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Stored locally on 127.0.0.1 · human-reviewed evidence only'),
    ).toBeInTheDocument();

    expect(screen.getByRole('link', { name: /Search archive/i })).toHaveAttribute(
      'href',
      '/repository',
    );
    expect(screen.getByRole('link', { name: /Import PDF/i })).toHaveAttribute('href', '/import');

    const reviewCount = screen.getByLabelText('2 records need review');
    expect(within(reviewCount).getByText('2')).toBeInTheDocument();
    expect(screen.getByText('Barangay Records Review')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByText('7 total records')).toBeInTheDocument();
    expect(screen.getByText('86')).toBeInTheDocument();
    expect(screen.getByText('Synthetic preview')).toBeInTheDocument();

    expect(screen.getByText('Offline Research Archive')).toBeInTheDocument();
    expect(screen.getByText('Repeated connectivity limitation')).toBeInTheDocument();
    expect(screen.getByText('Candidate evidence - not a proven research gap')).toBeInTheDocument();
    expect(screen.getByText('Corpus r14')).toBeInTheDocument();
    expect(screen.getByText('Current')).toBeInTheDocument();
    expect(screen.getAllByText('Refresh needed')).toHaveLength(2);

    const visibleCopy = container.textContent?.toLowerCase() ?? '';
    expect(visibleCopy).not.toMatch(/flowhub|slack|notion|trello|google hangouts|3x/);
  });

  it('shows honest empty and unavailable states when the local archive has no records', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          corpusKind: 'real',
          totalTheses: null,
          verifiedTheses: null,
          needsReview: null,
          searchablePages: null,
          reviewQueue: [],
          recentTheses: [],
          continuitySignals: [],
          revisions: {},
        }),
      ),
    );

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('No records are waiting')).toBeInTheDocument();
    expect(screen.getByText('Collection total unavailable')).toBeInTheDocument();
    expect(screen.getByText('No thesis has been imported')).toBeInTheDocument();
    expect(screen.getByText('No continuity candidate yet')).toBeInTheDocument();
    expect(screen.getByText('Candidate evidence - not a proven research gap')).toBeInTheDocument();
  });
});
