import { type KeyboardEvent, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookMarked,
  CalendarDays,
  CheckCircle2,
  FileKey2,
  FileText,
  Fingerprint,
  Network,
} from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import PdfViewer from '../components/PdfViewer';
import {
  DataMarker,
  DataStateBanner,
  EmptyState,
  EvidenceQuote,
  LoadingBlock,
  PageHeader,
  Panel,
  ReviewBadge,
  cx,
} from '../components/ui';
import { api } from '../lib/api';
import { demoThesisDetail } from '../lib/demo';
import { compactHash, formatDate, safeTitle } from '../lib/format';
import type { ThesisDetail, ThesisSection } from '../lib/types';
import { useRemoteData } from '../hooks/useRemoteData';

function normalizeDetail(value: ThesisDetail | undefined): ThesisDetail | undefined {
  if (!value) return undefined;
  return {
    ...value,
    authors: Array.isArray(value.authors) ? value.authors : [],
    sections: Array.isArray(value.sections) ? value.sections : [],
    keywords: Array.isArray(value.keywords) ? value.keywords : [],
    evidence: Array.isArray(value.evidence) ? value.evidence : [],
    topics: Array.isArray(value.topics) ? value.topics : [],
    methods: Array.isArray(value.methods) ? value.methods : [],
    technologies: Array.isArray(value.technologies) ? value.technologies : [],
  };
}

function SectionNotebook({ sections }: { sections: ThesisSection[] }) {
  const firstAvailable = Math.max(0, sections.findIndex((section) => section.text));
  const [selectedIndex, setSelectedIndex] = useState(firstAvailable);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIndex = Math.min(selectedIndex, Math.max(0, sections.length - 1));
  const active = sections[activeIndex];

  const selectTab = (index: number, moveFocus = false) => {
    setSelectedIndex(index);
    if (moveFocus) tabRefs.current[index]?.focus();
  };

  const handleTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % sections.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + sections.length) % sections.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = sections.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    selectTab(nextIndex, true);
  };

  if (!sections.length) {
    return (
      <EmptyState
        kind="insufficient"
        title="No structured sections recorded"
        detail="Open the source PDF for authoritative evidence or return this record to the verification desk."
      />
    );
  }

  return (
    <div className="section-notebook">
      <div className="section-notebook__tabs" role="tablist" aria-label="Verified thesis sections">
        {sections.map((section, index) => (
          <button
            key={section.id ?? `${section.kind}-${index}`}
            ref={(node) => {
              tabRefs.current[index] = node;
            }}
            id={`section-tab-${index}`}
            type="button"
            role="tab"
            aria-controls={`section-panel-${index}`}
            aria-selected={activeIndex === index}
            tabIndex={activeIndex === index ? 0 : -1}
            className={cx(activeIndex === index && 'is-active')}
            onClick={() => selectTab(index)}
            onKeyDown={(event) => handleTabKey(event, index)}
          >
            {section.label || section.kind.replaceAll('_', ' ')}
            <span className={cx('section-state-dot', `is-${section.reviewState}`)} aria-hidden="true" />
          </button>
        ))}
      </div>
      {active ? (
        <article
          className="section-notebook__page"
          id={`section-panel-${activeIndex}`}
          role="tabpanel"
          aria-labelledby={`section-tab-${activeIndex}`}
          tabIndex={0}
        >
          <div className="section-notebook__meta">
            <ReviewBadge state={active.reviewState} />
            <span>{active.sourceKind || 'unknown'} provenance</span>
            <span>
              {active.pageFrom
                ? `Source page ${active.pageFrom}${active.pageTo && active.pageTo !== active.pageFrom ? `–${active.pageTo}` : ''}`
                : 'Source page not recorded'}
            </span>
          </div>
          {active.text ? (
            <p>{active.text}</p>
          ) : (
            <div className="missing-field">
              <strong>Unavailable</strong>
              <span>No value was fabricated for this section.</span>
            </div>
          )}
        </article>
      ) : null}
    </div>
  );
}

export default function ThesisDetailPage() {
  const { thesisId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const remote = useRemoteData({
    load: (signal) => api.getThesis(thesisId, signal),
    demo: { ...demoThesisDetail, id: thesisId || demoThesisDetail.id },
    isEmpty: (value) => !value?.id,
    dependencies: [thesisId],
  });
  const detail = normalizeDetail(remote.data);
  const requestedPage = Number(searchParams.get('page'));
  const evidencePage = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : null;
  const setEvidencePage = (page: number | null) => {
    if (page && page > 0) setSearchParams({ page: String(page) }, { replace: true });
    else setSearchParams({}, { replace: true });
  };

  const initialEvidencePage = useMemo(() => {
    return evidencePage ?? detail?.evidence.find((item) => item.page)?.page ?? 1;
  }, [detail?.evidence, evidencePage]);

  const isFallbackDemo = remote.state === 'demo';
  const pdfUrl = detail?.sourceAvailable && !isFallbackDemo ? api.pdfUrl(detail.id) : null;

  return (
    <div className="page-stack thesis-detail-page">
      <PageHeader
        eyebrow="Research record"
        title={detail ? safeTitle(detail.title) : 'Opening research record…'}
        introduction="Structured fields are navigation aids. The preserved PDF remains the authoritative academic source."
        actions={
          <>
            <Link className="button button--quiet" to="/repository">
              <ArrowLeft aria-hidden="true" /> Repository
            </Link>
            {detail ? (
              <Link className="button button--secondary" to={`/related?source=${encodeURIComponent(detail.id)}`}>
                <Network aria-hidden="true" /> Related studies
              </Link>
            ) : null}
          </>
        }
      />

      <DataStateBanner state={remote.state} error={remote.error} onRetry={remote.reload} />

      {remote.state === 'loading' ? (
        <LoadingBlock label="Retrieving verified sections and source evidence…" />
      ) : detail ? (
        <>
          <section className="folio-cover">
            <div className="folio-cover__seal" aria-hidden="true">
              <BookMarked />
              <span>{detail.year ?? '—'}</span>
            </div>
            <div className="folio-cover__identity">
              <div className="folio-cover__badges">
                <ReviewBadge state={detail.status} />
                <DataMarker
                  kind={detail.corpusKind ?? (isFallbackDemo ? 'synthetic' : 'unknown')}
                  compact
                />
              </div>
              <h2>{safeTitle(detail.title)}</h2>
              <p>
                {detail.authors.length ? detail.authors.join(', ') : 'Author unavailable'}
                <span aria-hidden="true">·</span>
                {detail.program || 'Program unavailable'}
              </p>
            </div>
            <div className="folio-cover__catalog">
              <span>Catalog no.</span>
              <strong className="mono">{detail.id}</strong>
            </div>
          </section>

          <div className="source-facts" aria-label="Source facts">
            <div>
              <FileText aria-hidden="true" />
              <span>
                <small>Source</small>
                <strong>{detail.sourceFileName || 'Not recorded'}</strong>
              </span>
            </div>
            <div>
              <Fingerprint aria-hidden="true" />
              <span>
                <small>SHA-256</small>
                <strong className="mono">{compactHash(detail.sourceHash)}</strong>
              </span>
            </div>
            <div>
              <CalendarDays aria-hidden="true" />
              <span>
                <small>Verified</small>
                <strong>{formatDate(detail.verifiedAt)}</strong>
              </span>
            </div>
            <div>
              <FileKey2 aria-hidden="true" />
              <span>
                <small>Permission</small>
                <strong>{detail.permissionConfirmed ? 'Confirmed' : 'Not confirmed'}</strong>
              </span>
            </div>
          </div>

          <div className="folio-workspace">
            <Panel
              className="source-viewer-panel"
              eyebrow="Authoritative source"
              title="One-page evidence viewer"
              action={<span className="folio-label">{detail.pageCount ?? '—'} pages</span>}
            >
              <PdfViewer
                url={pdfUrl}
                label={safeTitle(detail.title)}
                requestedPage={initialEvidencePage}
                onPageChange={setEvidencePage}
                unavailableReason={
                  isFallbackDemo
                    ? 'Synthetic preview records intentionally have no fabricated source PDF.'
                    : 'The source is missing, restricted, or not available through the local API.'
                }
              />
            </Panel>

            <aside className="evidence-notebook" aria-labelledby="evidence-notebook-title">
              <div className="evidence-notebook__head">
                <p className="section-kicker">Evidence references</p>
                <h2 id="evidence-notebook-title">Trace this record</h2>
                <p>Select an excerpt to bring its cited page into the one-page viewer.</p>
              </div>
              {detail.evidence.length ? (
                <div className="evidence-notebook__stack">
                  {detail.evidence.map((evidence, index) => (
                    <EvidenceQuote
                      key={evidence.id ?? `${evidence.section}-${index}`}
                      excerpt={evidence.excerpt}
                      section={evidence.section}
                      page={evidence.page}
                      onOpen={evidence.page ? () => setEvidencePage(evidence.page ?? 1) : undefined}
                    />
                  ))}
                </div>
              ) : (
                <EmptyState
                  kind="insufficient"
                  title="No evidence references recorded"
                  detail="The source can still be reviewed directly. Add page references during verification."
                />
              )}
            </aside>
          </div>

          <Panel
            eyebrow="Reviewed research record"
            title="Structured section notebook"
            action={
              <span className="verified-only-note">
                <CheckCircle2 aria-hidden="true" /> Review state shown
              </span>
            }
          >
            <SectionNotebook sections={detail.sections} />
          </Panel>

          <div className="folio-bottom-grid">
            <Panel eyebrow="Index terms" title="Verified concepts">
              {detail.keywords.length || detail.topics?.length || detail.methods?.length ? (
                <div className="concept-cabinet">
                  {detail.keywords.map((keyword) => (
                    <span key={`keyword-${keyword}`}>
                      <small>Keyword</small>
                      <strong>{keyword}</strong>
                    </span>
                  ))}
                  {detail.topics?.map((topic) => (
                    <span key={`topic-${topic}`}>
                      <small>Topic</small>
                      <strong>{topic}</strong>
                    </span>
                  ))}
                  {detail.methods?.map((method) => (
                    <span key={`method-${method}`}>
                      <small>Method</small>
                      <strong>{method}</strong>
                    </span>
                  ))}
                </div>
              ) : (
                <EmptyState
                  kind="insufficient"
                  title="No verified concepts"
                  detail="Missing concepts remain absent instead of being automatically invented."
                />
              )}
            </Panel>
            <Panel eyebrow="Next action" title="Explore related studies">
              <div className="next-action-card">
                <Network aria-hidden="true" />
                <p>
                  Compare this verified record with explainable TF-IDF results and inspect the shared terms
                  that contributed to similarity.
                </p>
                <Link className="button button--primary" to={`/related?source=${encodeURIComponent(detail.id)}`}>
                  Review related studies <ArrowRight aria-hidden="true" />
                </Link>
              </div>
            </Panel>
          </div>
        </>
      ) : (
        <Panel>
          <EmptyState
            kind="search"
            title="Research record not found"
            detail="This local record may have been archived or the address may be incomplete."
            action={
              <Link className="button button--secondary" to="/repository">
                Return to repository
              </Link>
            }
          />
        </Panel>
      )}
    </div>
  );
}
