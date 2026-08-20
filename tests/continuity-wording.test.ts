import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requiredNotice = 'Candidate evidence - not a proven research gap';

describe('academic continuity decision boundary', () => {
  it.each([
    'src/client/pages/DashboardPage.tsx',
    'src/client/pages/RelatedComparePage.tsx',
    'src/client/pages/AnalyticsContinuityPage.tsx',
  ])('renders the exact candidate-evidence notice in %s', (relativePath) => {
    const source = readFileSync(path.join(repositoryRoot, relativePath), 'utf8');
    expect(source).toContain(requiredNotice);
  });

  it('keeps the exact notice in the shared API contract', () => {
    const domain = readFileSync(path.join(repositoryRoot, 'src/shared/domain.ts'), 'utf8');
    const api = readFileSync(path.join(repositoryRoot, 'src/shared/api.ts'), 'utf8');
    expect(domain).toContain(`notice: '${requiredNotice}'`);
    expect(api).toContain(`notice: '${requiredNotice}'`);
  });
});
