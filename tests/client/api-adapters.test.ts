import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  adaptPqlError,
  adaptPqlResult,
  adaptThesisDetail,
  api,
} from '../../src/client/lib/api.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('client API contract adapters', () => {
  it('maps backend PQL token locations without losing their source positions', () => {
    const result = adaptPqlResult(
      {
        tokens: [
          {
            type: 'TEXT_MATCHES',
            lexeme: 'TEXT MATCHES',
            location: { line: 3, column: 5 },
          },
        ],
        items: [],
        diagnostics: [],
        corpusRevision: 12,
        durationMs: 1.25,
      },
      'FIND RESEARCH',
    );

    expect(result.tokens).toEqual([
      { kind: 'TEXT_MATCHES', lexeme: 'TEXT MATCHES', line: 3, column: 5 },
    ]);
    expect(result).toMatchObject({ corpusRevision: 12, durationMs: 1.25, rows: [] });
  });

  it('turns structured PQL 4xx envelopes into located diagnostics with no substitute rows', () => {
    const result = adaptPqlError(
      new ApiError('Relevance sorting requires a full-text predicate.', 400, {
        error: {
          code: 'PQL_RELEVANCE',
          message: 'Relevance sorting requires TEXT MATCHES evidence.',
          location: { line: 2, column: 19 },
        },
      }),
      'FIND RESEARCH SORT BY relevance',
    );

    expect(result).toMatchObject({
      rows: [],
      tokens: [],
      ast: null,
      plan: null,
      diagnostics: [
        {
          stage: 'semantic',
          code: 'PQL_RELEVANCE',
          message: 'Relevance sorting requires TEXT MATCHES evidence.',
          line: 2,
          column: 19,
        },
      ],
    });
    expect(adaptPqlError(new ApiError('offline', 0), 'FIND RESEARCH')).toBeNull();
  });

  it('uses the nested source-file page count returned by the thesis detail API', () => {
    const detail = adaptThesisDetail({
      id: 'nested-pages',
      title: 'Nested page count',
      status: 'verified',
      reviewState: 'verified',
      corpusKind: 'real',
      authorNames: [],
      sections: [],
      sourceFile: {
        id: 'source-nested-pages',
        originalName: 'nested-pages.pdf',
        pageCount: 37,
        permissionAttested: true,
      },
    });

    expect(detail.pageCount).toBe(37);
    expect(detail.sourceFileName).toBe('nested-pages.pdf');
    expect(detail.permissionConfirmed).toBe(true);
  });

  it('posts a human confirmation separately from the computed comparison', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            id: 'relationship-1',
            sourceThesisId: 'source-1',
            targetThesisId: 'target-1',
            relationshipType: 'related',
            reviewState: 'confirmed',
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.confirmRelationship('source-1', 'target-1')).resolves.toMatchObject({
      id: 'relationship-1',
      reviewState: 'confirmed',
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/relationships');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      sourceThesisId: 'source-1',
      targetThesisId: 'target-1',
      relationshipType: 'related',
      reviewState: 'confirmed',
    });
  });
});
