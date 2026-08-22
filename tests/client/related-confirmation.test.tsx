// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../src/client/lib/api.js';
import { demoThesisDetail } from '../../src/client/lib/demo.js';
import RelatedComparePage from '../../src/client/pages/RelatedComparePage.js';
import type { ThesisDetail, ThesisSummary } from '../../src/client/lib/types.js';

const source: ThesisDetail = {
  ...demoThesisDetail,
  id: 'source-live',
  title: 'Source live thesis',
  corpusKind: 'real',
  status: 'verified',
};
const target: ThesisDetail = {
  ...demoThesisDetail,
  id: 'target-live',
  title: 'Target live thesis',
  corpusKind: 'real',
  status: 'verified',
};
const catalog: ThesisSummary[] = [source, target];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('related-study human decision boundary', () => {
  it('records confirmation after comparison while keeping computed evidence labeled separately', async () => {
    vi.spyOn(api, 'getTheses').mockResolvedValue({
      items: catalog,
      meta: { page: 1, pageSize: 100, total: catalog.length, totalPages: 1, corpusRevision: 8 },
    });
    vi.spyOn(api, 'getThesis').mockResolvedValue(source);
    vi.spyOn(api, 'getRelated').mockResolvedValue([
      {
        thesis: target,
        similarity: 0.42,
        sharedTerms: ['offline'],
        algorithm: 'tfidf_cosine_v1',
        corpusRevision: 8,
      },
    ]);
    const compare = vi.spyOn(api, 'compare').mockResolvedValue({
      left: source,
      right: target,
      sharedTerms: ['offline'],
      notes: ['Computed similarity evidence only.'],
    });
    const confirm = vi.spyOn(api, 'confirmRelationship').mockResolvedValue({
      id: 'relationship-live-1',
      sourceThesisId: source.id,
      targetThesisId: target.id,
      reviewState: 'confirmed',
    });
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/related?source=source-live']}>
        <RelatedComparePage />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole('button', { name: 'Compare evidence' }));
    expect(compare).toHaveBeenCalledWith([source.id, target.id]);
    expect(await screen.findByText('Computed similarity evidence only.')).toBeInTheDocument();
    expect(screen.getByText(/The computed score remains unchanged/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save human-confirmed relationship' }));

    expect(confirm).toHaveBeenCalledWith(source.id, target.id);
    expect(await screen.findByRole('button', { name: 'Human relationship recorded' })).toBeDisabled();
    expect(
      screen.getByText(/Human-confirmed relationship relationship-live-1 was stored/),
    ).toBeInTheDocument();
  });
});
