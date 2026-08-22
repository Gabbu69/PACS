// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../src/client/lib/api.js';
import RepositoryPage from '../../src/client/pages/RepositoryPage.js';
import type { ThesisSummary } from '../../src/client/lib/types.js';

function record(id: string, title: string): ThesisSummary {
  return {
    id,
    title,
    authors: [],
    year: 2026,
    program: 'BSCS',
    status: 'verified',
    corpusKind: 'synthetic',
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('repository server pagination', () => {
  it('honors the saved page size and reaches records after the first page', async () => {
    vi.spyOn(api, 'getSettings').mockResolvedValue({ defaultPageSize: 2 });
    vi.spyOn(api, 'getSearchFacets').mockResolvedValue({
      years: [2026], programs: ['BSCS'], topics: [], methods: [], technologies: [],
    });
    const first = [record('one', 'First thesis'), record('two', 'Second thesis')];
    const second = [record('three', 'Third thesis')];
    const getTheses = vi.spyOn(api, 'getTheses').mockImplementation(async (filters = {}) => ({
      items: filters.page === 2 ? second : first,
      meta: { page: filters.page ?? 1, pageSize: 2, total: 3, totalPages: 2, corpusRevision: 7 },
    }));
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/repository']}>
        <RepositoryPage />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('link', { name: 'First thesis' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('link', { name: 'Third thesis' })).toBeInTheDocument();
    expect(getTheses).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, pageSize: 2 }), expect.any(AbortSignal));
  });
});
