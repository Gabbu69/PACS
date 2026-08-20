// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PageHeader, Panel } from '../../src/client/components/ui.js';

afterEach(cleanup);

describe('shared UI variants', () => {
  it('renders a centered page header with actions and a trust line', () => {
    const { container } = render(
      <PageHeader
        eyebrow="Local research desk"
        title="Keep research connected to its evidence."
        introduction="Preserve permitted theses."
        variant="centered"
        actions={<button type="button">Search archive</button>}
        trustLine={<span>Stored locally on 127.0.0.1</span>}
      />,
    );

    expect(container.querySelector('.page-header')).toHaveClass('page-header--centered');
    expect(screen.getByRole('button', { name: 'Search archive' })).toBeInTheDocument();
    expect(screen.getByText('Stored locally on 127.0.0.1').closest('.page-header__trust')).not.toBeNull();
  });

  it('defaults page headers and panels to their compact plain treatments', () => {
    const { container } = render(
      <>
        <PageHeader eyebrow="Repository" title="Search verified research." introduction="Evidence first." />
        <Panel ariaLabel="Default panel">Content</Panel>
      </>,
    );

    expect(container.querySelector('.page-header')).toHaveClass('page-header--compact');
    expect(screen.getByRole('region', { name: 'Default panel' })).toHaveClass('paper-panel--plain');
  });

  it('applies mint and dark panel tones without changing panel semantics', () => {
    render(
      <>
        <Panel ariaLabel="Mint evidence" tone="mint">Verified evidence</Panel>
        <Panel ariaLabel="Dark trace" tone="dark">Prepared plan</Panel>
      </>,
    );

    expect(screen.getByRole('region', { name: 'Mint evidence' })).toHaveClass('paper-panel--mint');
    expect(screen.getByRole('region', { name: 'Dark trace' })).toHaveClass('paper-panel--dark');
  });
});
