import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/server/app.js';
import { createTestPacs } from '../helpers/temp-pacs.js';

function appFixture() {
  const pacs = createTestPacs();
  return { pacs, app: createApp({ manager: pacs.databases, serveStatic: false }) };
}

describe('PACS HTTP contract', () => {
  it('publishes the versioned health envelope with local security headers', async () => {
    const { app } = appFixture();
    const response = await request(app).get('/api/v1/health').expect(200);

    expect(response.body).toMatchObject({ data: { status: 'ok' } });
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['content-security-policy']).toContain("default-src 'self'");
    expect(response.headers['cross-origin-resource-policy']).toBe('same-origin');
  });

  it('bounds list pagination and returns stable validation envelopes', async () => {
    const { app, pacs } = appFixture();
    const insert = pacs.databases.operational.prepare(
      `INSERT INTO theses(
        id, title, status, review_state, corpus_kind, revision, created_at, updated_at
      ) VALUES (?, ?, 'draft', 'needs_review', 'synthetic', 1, ?, ?)`,
    );
    const now = '2026-08-20T00:00:00.000Z';
    for (let index = 0; index < 105; index += 1) {
      insert.run(`page-${String(index).padStart(3, '0')}`, `Pagination ${index}`, now, now);
    }

    const bounded = await request(app)
      .get('/api/v1/theses')
      .query({ corpusKind: 'synthetic', page: -4, pageSize: 999 })
      .expect(200);
    expect(bounded.body.data.items).toHaveLength(100);
    expect(bounded.body.meta).toMatchObject({
      page: 1,
      pageSize: 100,
      total: 105,
      totalPages: 2,
    });

    const invalidYear = await request(app)
      .get('/api/v1/theses')
      .query({ year: '2024.5' })
      .expect(400);
    expect(invalidYear.body).toEqual({
      error: { code: 'INVALID_QUERY', message: 'year must be a whole number.', field: 'year' },
    });
    const unknown = await request(app).get('/api/v1/not-a-route').expect(404);
    expect(unknown.body.error).toMatchObject({ code: 'API_NOT_FOUND' });
  });

  it('keeps PQL diagnostics and rejected multipart imports inside the API boundary', async () => {
    const { app, pacs } = appFixture();

    const missingPql = await request(app).post('/api/v1/pql/execute').send({}).expect(400);
    expect(missingPql.body.error).toMatchObject({ code: 'PQL_QUERY_REQUIRED', field: 'query' });
    const relevance = await request(app)
      .post('/api/v1/pql/execute')
      .send({ query: 'FIND RESEARCH WHERE topic CONTAINS "offline" SORT BY relevance' })
      .expect(400);
    expect(relevance.body.error).toMatchObject({
      code: 'PQL_RELEVANCE',
      location: { line: 1, column: expect.any(Number) },
    });

    const wrongEncoding = await request(app).post('/api/v1/imports').send({}).expect(415);
    expect(wrongEncoding.body.error).toMatchObject({ code: 'MULTIPART_REQUIRED' });

    const permission = await request(app)
      .post('/api/v1/imports')
      .field('permissionAttested', 'false')
      .attach('file', Buffer.from('%PDF-1.4\n%%EOF\n'), {
        filename: 'permission.pdf',
        contentType: 'application/pdf',
      })
      .expect(422);
    expect(permission.body.error).toMatchObject({
      code: 'PERMISSION_REQUIRED',
      field: 'permissionAttested',
    });

    const wrongMime = await request(app)
      .post('/api/v1/imports')
      .field('permissionAttested', 'true')
      .attach('file', Buffer.from('%PDF-1.4\n%%EOF\n'), {
        filename: 'wrong-mime.pdf',
        contentType: 'text/plain',
      })
      .expect(415);
    expect(wrongMime.body.error).toMatchObject({ code: 'PDF_REQUIRED', field: 'file' });

    const incoming = path.join(pacs.storageDir, '.incoming');
    expect(readdirSync(incoming)).toEqual([]);
    expect(
      (pacs.databases.operational.prepare('SELECT count(*) AS count FROM theses').get() as {
        count: number;
      }).count,
    ).toBe(0);
  });

  it('serves only the resolved stored PDF and implements single byte ranges', async () => {
    const { app, pacs } = appFixture();
    const bytes = Buffer.from('%PDF-1.4\n0123456789abcdefghijklmnopqrstuvwxyz\n%%EOF\n');
    const relativePath = 'theses/range-fixture.pdf';
    const absolutePath = path.join(pacs.storageDir, ...relativePath.split('/'));
    mkdirSync(path.dirname(absolutePath), { recursive: true });
    writeFileSync(absolutePath, bytes);
    const now = '2026-08-20T00:00:00.000Z';
    pacs.databases.operational
      .prepare(
        `INSERT INTO theses(
          id, title, status, review_state, corpus_kind, revision, created_at, updated_at
        ) VALUES ('range', 'Range fixture', 'draft', 'needs_review', 'synthetic', 1, ?, ?)`,
      )
      .run(now, now);
    pacs.databases.operational
      .prepare(
        `INSERT INTO source_files(
          id, thesis_id, original_name, stored_relative_path, mime_type, size_bytes, sha256,
          permission_attested, extraction_state, imported_at
        ) VALUES ('source-range', 'range', 'range fixture.pdf', ?, 'application/pdf', ?, ?, 1,
                  'searchable', ?)`,
      )
      .run(relativePath, bytes.length, createHash('sha256').update(bytes).digest('hex'), now);

    const partial = await request(app)
      .get('/api/v1/theses/range/pdf')
      .set('Range', 'bytes=5-9')
      .expect(206);
    expect(partial.headers['accept-ranges']).toBe('bytes');
    expect(partial.headers['content-range']).toBe(`bytes 5-9/${bytes.length}`);
    expect(partial.headers['content-length']).toBe('5');
    expect(Buffer.from(partial.body)).toEqual(bytes.subarray(5, 10));

    const invalidRange = await request(app)
      .get('/api/v1/theses/range/pdf')
      .set('Range', 'bytes=0-1,3-4')
      .expect(416);
    expect(invalidRange.headers['content-range']).toBe(`bytes */${bytes.length}`);
  });

  it('reports one consistent offline revision ledger on dashboard and system status', async () => {
    const { app, pacs } = appFixture();
    const now = '2026-08-20T00:00:00.000Z';
    pacs.databases.operational
      .prepare(
        `INSERT INTO theses(
          id, title, status, review_state, corpus_kind, revision, created_at, updated_at, verified_at
        ) VALUES ('ledger', 'Ledger fixture', 'verified', 'verified', 'real', 1, ?, ?, ?)`,
      )
      .run(now, now, now);
    pacs.databases.operational
      .prepare(
        `INSERT INTO source_files(
          id, thesis_id, original_name, stored_relative_path, mime_type, size_bytes, sha256,
          permission_attested, extraction_state, imported_at
        ) VALUES ('ledger-file', 'ledger', 'ledger.pdf', 'theses/ledger.pdf',
                  'application/pdf', 1, ?, 1, 'searchable', ?)`,
      )
      .run('a'.repeat(64), now);
    pacs.databases.operational
      .prepare(
        `INSERT INTO source_pages(
          id, source_file_id, thesis_id, page_number, extracted_text, review_state, verified_at
        ) VALUES ('ledger-page', 'ledger-file', 'ledger', 1, 'Verified searchable evidence',
                  'verified', ?)`,
      )
      .run(now);
    pacs.databases.operational
      .prepare(
        `UPDATE corpus_state
         SET source_revision = 3, fts_revision = 3, mining_revision = 2,
             warehouse_revision = 0, updated_at = ?
         WHERE singleton = 1`,
      )
      .run(now);

    const [dashboard, system] = await Promise.all([
      request(app).get('/api/v1/dashboard').expect(200),
      request(app).get('/api/v1/system/status').expect(200),
    ]);
    const expectedLedger = {
      corpus: 3,
      search: 3,
      mining: 2,
      warehouse: 0,
      searchState: 'current',
      miningState: 'stale',
      warehouseState: 'never_run',
    };

    for (const response of [dashboard, system]) {
      expect(response.body.data).toMatchObject({
        corpusKind: 'real',
        searchablePages: 1,
        offlineReady: true,
        revisions: expectedLedger,
      });
    }
    expect(dashboard.body.data).toMatchObject({ corpusRevision: 3, warehouseStale: true });
    expect(system.body.data).toMatchObject({
      corpus: { kind: 'real', revision: 3 },
      warehouse: { latestSourceRevision: null, stale: true },
      offlineRuntime: true,
    });
  });

  it('stores a human-confirmed relationship as a separate audited decision', async () => {
    const { app, pacs } = appFixture();
    const now = '2026-08-20T00:00:00.000Z';
    const insert = pacs.databases.operational.prepare(
      `INSERT INTO theses(
        id, title, status, review_state, corpus_kind, revision, created_at, updated_at, verified_at
      ) VALUES (?, ?, 'verified', 'verified', 'real', 1, ?, ?, ?)`,
    );
    insert.run('relationship-source', 'Relationship source', now, now, now);
    insert.run('relationship-target', 'Relationship target', now, now, now);

    const response = await request(app)
      .post('/api/v1/relationships')
      .send({
        sourceThesisId: 'relationship-source',
        targetThesisId: 'relationship-target',
        relationshipType: 'related',
        reviewState: 'confirmed',
      })
      .expect(201);

    expect(response.body.data).toMatchObject({
      id: expect.any(String),
      sourceThesisId: 'relationship-source',
      targetThesisId: 'relationship-target',
      relationshipType: 'related',
      reviewState: 'confirmed',
    });
    expect(
      pacs.databases.operational
        .prepare(
          `SELECT source_thesis_id AS sourceThesisId, target_thesis_id AS targetThesisId,
                  relationship_type AS relationshipType, review_state AS reviewState,
                  computed_score AS computedScore
           FROM research_relationships`,
        )
        .get(),
    ).toEqual({
      sourceThesisId: 'relationship-source',
      targetThesisId: 'relationship-target',
      relationshipType: 'related',
      reviewState: 'confirmed',
      computedScore: null,
    });
    expect(
      pacs.databases.operational
        .prepare("SELECT event_type AS eventType FROM audit_events WHERE entity_type = 'relationship'")
        .get(),
    ).toEqual({ eventType: 'relationship.updated' });
    expect(
      pacs.databases.operational
        .prepare('SELECT source_revision AS sourceRevision, relationship_revision AS relationshipRevision FROM corpus_state WHERE singleton = 1')
        .get(),
    ).toEqual({ sourceRevision: 0, relationshipRevision: 1 });

    await request(app)
      .post('/api/v1/relationships')
      .send({
        sourceThesisId: 'relationship-source',
        targetThesisId: 'relationship-source',
        reviewState: 'confirmed',
      })
      .expect(400);
  });

  it('saves reusable PQL text without changing the content revision', async () => {
    const { app, pacs } = appFixture();
    const created = await request(app)
      .post('/api/v1/pql/saved')
      .send({ name: 'Recent studies', queryText: 'FIND RESEARCH WHERE year >= 2024 LIMIT 10' })
      .expect(201);
    expect(created.body.data).toMatchObject({ name: 'Recent studies' });

    const listed = await request(app).get('/api/v1/pql/saved').expect(200);
    expect(listed.body.data.items).toHaveLength(1);

    await request(app)
      .patch(`/api/v1/pql/saved/${created.body.data.id}`)
      .send({ name: 'Recent verified studies' })
      .expect(200);
    await request(app).delete(`/api/v1/pql/saved/${created.body.data.id}`).expect(204);
    expect(pacs.databases.operational.prepare('SELECT source_revision AS revision FROM corpus_state WHERE singleton = 1').get()).toEqual({ revision: 0 });
  });
});
