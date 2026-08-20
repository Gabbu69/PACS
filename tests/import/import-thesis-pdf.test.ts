import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { importThesisPdf } from '../../src/server/import/importThesisPdf.js';
import { createTestPacs } from '../helpers/temp-pacs.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const validFixture = path.join(
  repositoryRoot,
  'storage',
  'demo-fixtures',
  '01-offline-crop-planning-desk.pdf',
);

describe('PDF import security and idempotency', () => {
  it('copies an accepted PDF to an application-owned path and returns the same record on idempotent import', async () => {
    const pacs = createTestPacs();
    const first = await importThesisPdf({
      manager: pacs.databases,
      sourcePath: validFixture,
      originalName: 'permitted-synthetic.pdf',
      mimeType: 'application/pdf',
      permissionAttested: true,
      metadata: {
        title: 'Permitted synthetic import',
        year: 2025,
        corpusKind: 'synthetic',
      },
    });

    expect(first.thesis).toMatchObject({
      title: 'Permitted synthetic import',
      status: 'draft',
      reviewState: 'needs_review',
      corpusKind: 'synthetic',
      sourceFile: {
        originalName: 'permitted-synthetic.pdf',
        permissionAttested: true,
        extractionState: 'searchable',
      },
    });
    expect(first.extractedPageCount).toBe(3);
    expect(first.searchablePageCount).toBe(3);
    expect(first.thesis.sourceFile?.pageCount).toBe(3);
    const stored = pacs.databases.operational
      .prepare('SELECT stored_relative_path AS path FROM source_files WHERE thesis_id = ?')
      .get(first.thesis.id) as { path: string };
    expect(stored.path).toMatch(/^theses\/2025\/[0-9a-f-]+\.pdf$/);
    expect(stored.path).not.toContain('permitted-synthetic');

    await expect(
      importThesisPdf({
        manager: pacs.databases,
        sourcePath: validFixture,
        originalName: 'renamed-copy.pdf',
        permissionAttested: true,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'DUPLICATE_PDF' });

    const duplicate = await importThesisPdf({
      manager: pacs.databases,
      sourcePath: validFixture,
      originalName: 'renamed-copy.pdf',
      permissionAttested: true,
      onDuplicate: 'return',
    });
    expect(duplicate.thesis.id).toBe(first.thesis.id);
    expect(duplicate.warnings.join(' ')).toMatch(/already imported/i);
    expect(
      (pacs.databases.operational.prepare('SELECT count(*) AS count FROM source_files').get() as {
        count: number;
      }).count,
    ).toBe(1);
  });

  it.each([
    {
      label: 'path-like filename',
      input: { originalName: '../escape.pdf', permissionAttested: true },
      code: 'UNSAFE_FILENAME',
      status: 400,
    },
    {
      label: 'wrong extension',
      input: { originalName: 'not-a-pdf.txt', permissionAttested: true },
      code: 'PDF_REQUIRED',
      status: 415,
    },
    {
      label: 'wrong media type',
      input: {
        originalName: 'looks-valid.pdf',
        mimeType: 'text/plain',
        permissionAttested: true,
      },
      code: 'PDF_REQUIRED',
      status: 415,
    },
    {
      label: 'missing permission attestation',
      input: { originalName: 'looks-valid.pdf', permissionAttested: false },
      code: 'PERMISSION_REQUIRED',
      status: 422,
    },
  ])('rejects $label without publishing a record', async ({ input, code, status }) => {
    const pacs = createTestPacs();
    await expect(
      importThesisPdf({
        manager: pacs.databases,
        sourcePath: validFixture,
        ...input,
      }),
    ).rejects.toMatchObject({ code, status });
    expect(
      (pacs.databases.operational.prepare('SELECT count(*) AS count FROM theses').get() as {
        count: number;
      }).count,
    ).toBe(0);
  });

  it('rejects a spoofed PDF signature and an oversized file before copying', async () => {
    const pacs = createTestPacs();
    const spoofed = path.join(pacs.root, 'spoofed.pdf');
    writeFileSync(spoofed, 'not a PDF');
    await expect(
      importThesisPdf({
        manager: pacs.databases,
        sourcePath: spoofed,
        permissionAttested: true,
      }),
    ).rejects.toMatchObject({ status: 415, code: 'INVALID_PDF' });

    const oversized = path.join(pacs.root, 'oversized.pdf');
    writeFileSync(oversized, `%PDF-${'x'.repeat(64)}`);
    pacs.databases.config.maxUploadBytes = 16;
    await expect(
      importThesisPdf({
        manager: pacs.databases,
        sourcePath: oversized,
        permissionAttested: true,
      }),
    ).rejects.toMatchObject({ status: 413, code: 'UPLOAD_TOO_LARGE' });

    expect(
      (pacs.databases.operational.prepare('SELECT count(*) AS count FROM source_files').get() as {
        count: number;
      }).count,
    ).toBe(0);
  });
});
