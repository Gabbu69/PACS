import { ChangeEvent, DragEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  FileText,
  FileUp,
  Fingerprint,
  HardDrive,
  LoaderCircle,
  Save,
  ScanText,
  ShieldCheck,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, normalizeThesisList } from '../lib/api';
import { demoReviewDetail, demoTheses } from '../lib/demo';
import { compactHash, formatBytes, formatDate, safeTitle } from '../lib/format';
import type { ReviewSourcePage, ThesisDetail, ThesisSummary } from '../lib/types';
import { useRemoteData } from '../hooks/useRemoteData';
import PdfViewer from '../components/PdfViewer';
import {
  DataMarker,
  DataStateBanner,
  EmptyState,
  LoadingBlock,
  PageHeader,
  Panel,
  ReviewBadge,
  cx,
} from '../components/ui';

type ActionState = 'idle' | 'working' | 'success' | 'error';

interface ReviewDraft {
  title: string;
  year: string;
  abstract: string;
  methodology: string;
  limitations: string;
  recommendations: string;
  abstractPage: string;
  methodologyPage: string;
  limitationsPage: string;
  recommendationsPage: string;
}

const emptyDraft: ReviewDraft = {
  title: '',
  year: '',
  abstract: '',
  methodology: '',
  limitations: '',
  recommendations: '',
  abstractPage: '',
  methodologyPage: '',
  limitationsPage: '',
  recommendationsPage: '',
};

function draftFromDetail(detail: ThesisDetail | null): ReviewDraft {
  if (!detail) return emptyDraft;
  const section = (kind: string) => detail.sections.find((item) => item.kind === kind)?.text ?? '';
  const sectionPage = (kind: string) => {
    const page = detail.sections.find((item) => item.kind === kind)?.pageFrom;
    return page ? String(page) : '';
  };
  return {
    title: detail.title ?? '',
    year: detail.year ? String(detail.year) : '',
    abstract: section('abstract') || detail.abstract || '',
    methodology: section('methodology'),
    limitations: section('limitations'),
    recommendations: section('recommendations'),
    abstractPage: sectionPage('abstract'),
    methodologyPage: sectionPage('methodology'),
    limitationsPage: sectionPage('limitations'),
    recommendationsPage: sectionPage('recommendations'),
  };
}

function ImportDropzone({
  file,
  onFile,
  disabled,
}: {
  file: File | null;
  onFile: (file: File | null) => void;
  disabled: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const acceptFile = (candidate: File | undefined) => {
    if (!candidate) return;
    onFile(candidate);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (!disabled) acceptFile(event.dataTransfer.files[0]);
  };

  return (
    <div
      className={cx('import-dropzone', dragging && 'is-dragging', file && 'has-file')}
      onDragEnter={() => setDragging(true)}
      onDragLeave={() => setDragging(false)}
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleDrop}
    >
      <input
        ref={inputRef}
        className="sr-only"
        id="thesis-pdf"
        aria-label="Prepared thesis PDF"
        type="file"
        accept="application/pdf,.pdf"
        disabled={disabled}
        onChange={(event: ChangeEvent<HTMLInputElement>) => acceptFile(event.target.files?.[0])}
      />
      <span className="import-dropzone__icon">
        {file ? <FileCheck2 aria-hidden="true" /> : <FileUp aria-hidden="true" />}
      </span>
      {file ? (
        <>
          <strong>{file.name}</strong>
          <span>{formatBytes(file.size)} · ready for local copy</span>
          <button className="text-button" type="button" onClick={() => onFile(null)}>
            Choose a different PDF
          </button>
        </>
      ) : (
        <>
          <strong>Bring a prepared thesis PDF to the desk</strong>
          <span>Drop one file here, or choose it from an SD card or local folder.</span>
          <button
            className="button button--secondary"
            type="button"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            Choose PDF
          </button>
        </>
      )}
      <small>Searchable PDF preferred · no OCR is performed · maximum 50 MB by default</small>
    </div>
  );
}

export default function ImportVerificationPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queueRemote = useRemoteData({
    load: (signal) =>
      api.getTheses({ reviewState: 'needs_review', pageSize: 30 }, signal).then((page) => page.items),
    demo: demoTheses.filter((thesis) => thesis.status === 'needs_review'),
    isEmpty: (value) => normalizeThesisList(value).length === 0,
  });
  const queue = normalizeThesisList(queueRemote.data);
  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('review'));
  const [detail, setDetail] = useState<ThesisDetail | null>(null);
  const [reviewPages, setReviewPages] = useState<ReviewSourcePage[]>([]);
  const [approvedSectionIds, setApprovedSectionIds] = useState<string[]>([]);
  const [approvedPageNumbers, setApprovedPageNumbers] = useState<number[]>([]);
  const [reviewPdfPage, setReviewPdfPage] = useState(1);
  const [verificationHistory, setVerificationHistory] = useState<Array<{
    id: string;
    action: string;
    thesisRevision: number;
    reviewer: string | null;
    note: string | null;
    createdAt: string;
  }>>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ReviewDraft>(emptyDraft);
  const [file, setFile] = useState<File | null>(null);
  const [permissionAttested, setPermissionAttested] = useState(false);
  const [uploadState, setUploadState] = useState<ActionState>('idle');
  const [reviewState, setReviewState] = useState<ActionState>('idle');
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);
  const [reviewMessage, setReviewMessage] = useState<string | null>(null);
  const activeSelectedId = selectedId ?? queue[0]?.id ?? null;
  const isDirty = useMemo(
    () => detail !== null && JSON.stringify(draft) !== JSON.stringify(draftFromDetail(detail)),
    [detail, draft],
  );

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!isDirty) return;
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty]);

  useEffect(() => {
    if (!activeSelectedId) return undefined;
    let active = true;
    if (queueRemote.state === 'demo' || activeSelectedId.startsWith('demo-')) {
      const selectedSummary = queue.find((item) => item.id === activeSelectedId);
      const demoDetail = activeSelectedId === 'demo-003'
        ? demoReviewDetail
        : { ...demoReviewDetail, ...selectedSummary, id: activeSelectedId };
      queueMicrotask(() => {
        if (!active) return;
        setDetail(demoDetail);
        setReviewPages([]);
        setApprovedSectionIds([]);
        setApprovedPageNumbers([]);
        setReviewPdfPage(1);
        setVerificationHistory([]);
        setDraft(draftFromDetail(demoDetail));
        setDetailError(null);
        setDetailLoading(false);
      });
      return () => {
        active = false;
      };
    }

    const controller = new AbortController();
    queueMicrotask(() => {
      if (!active) return;
      setDetailLoading(true);
      setDetailError(null);
    });
    void api
      .getReviewWorkspace(activeSelectedId, controller.signal)
      .then((workspace) => {
        if (controller.signal.aborted) return;
        setDetail(workspace.thesis);
        setReviewPages(workspace.pages);
        setVerificationHistory(workspace.verificationHistory);
        setApprovedSectionIds([]);
        setApprovedPageNumbers([]);
        setReviewPdfPage(
          workspace.thesis.sections.find((section) => section.pageFrom)?.pageFrom ?? 1,
        );
        setDraft(draftFromDetail(workspace.thesis));
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setDetailError(error instanceof Error ? error.message : 'The record could not be opened.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [activeSelectedId, queue, queueRemote.state]);

  const unresolvedCount = useMemo(() => {
    if (!detail) return 0;
    return detail.sections.filter((section) => section.reviewState === 'needs_review').length;
  }, [detail]);

  const updateDraft = (field: keyof ReviewDraft, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
    setReviewState('idle');
    setReviewMessage(null);
  };

  const handleImport = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file) return;
    if (!permissionAttested) {
      setUploadState('error');
      setUploadMessage('Confirm repository permission before copying this PDF into PACS.');
      return;
    }
    if (file.type && file.type !== 'application/pdf') {
      setUploadState('error');
      setUploadMessage('Choose a PDF file. PACS does not accept other document formats.');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setUploadState('error');
      setUploadMessage('This PDF is larger than the current 50 MB import limit.');
      return;
    }
    setUploadState('working');
    setUploadMessage('Copying the source into PACS local storage…');
    try {
      const imported = await api.importPdf(file, permissionAttested);
      setUploadState('success');
      setUploadMessage('The source was copied locally. Review extracted evidence before verification.');
      setFile(null);
      setPermissionAttested(false);
      setSelectedId(imported.id);
      setSearchParams({ review: imported.id });
      queueRemote.reload();
    } catch (error) {
      setUploadState('error');
      setUploadMessage(error instanceof Error ? error.message : 'The local import failed.');
    }
  };

  const saveReview = async () => {
    if (!detail) return;
    if (queueRemote.state === 'demo' || detail.id.startsWith('demo-')) {
      setReviewState('success');
      setReviewMessage('Preview only: edits were not stored because this is synthetic demonstration data.');
      return;
    }
    setReviewState('working');
    setReviewMessage('Saving review decisions…');
    try {
      const saved = await api.saveReview(detail.id, {
        expectedRevision: detail.revision ?? undefined,
        title: draft.title || null,
        year: draft.year ? Number(draft.year) : null,
        ...(draft.abstract ? {} : { abstract: null }),
        ...(draft.methodology ? {} : { methodology: null }),
        ...(draft.limitations ? {} : { limitations: null }),
        ...(draft.recommendations ? {} : { recommendations: null }),
        sections: [
          ['abstract', draft.abstract, draft.abstractPage],
          ['methodology', draft.methodology, draft.methodologyPage],
          ['limitations', draft.limitations, draft.limitationsPage],
          ['recommendations', draft.recommendations, draft.recommendationsPage],
        ].flatMap(([kind, content, sourcePage]) => {
          if (!content) return [];
          const existing = detail.sections.find((section) => section.kind === kind);
          const pageNumber = sourcePage ? Number(sourcePage) : null;
          return [{
            id: existing?.id,
            kind,
            content,
            provenance: 'manual',
            sourcePageStart: pageNumber,
            sourcePageEnd: pageNumber,
          }];
        }),
      });
      setDetail(saved);
      setDraft(draftFromDetail(saved));
      setReviewState('success');
      setReviewMessage('Review decisions saved. Edited verified values return to needs review.');
    } catch (error) {
      setReviewState('error');
      setReviewMessage(error instanceof Error ? error.message : 'Review changes could not be saved.');
    }
  };

  const verifyRecord = async () => {
    if (!detail) return;
    if (queueRemote.state === 'demo' || detail.id.startsWith('demo-')) {
      setReviewState('success');
      setReviewMessage('Preview only: no synthetic record was promoted into the verified corpus.');
      return;
    }
    setReviewState('working');
    setReviewMessage('Checking required review decisions…');
    try {
      const verified = await api.verifyThesis(detail.id, {
        expectedRevision: detail.revision ?? undefined,
        sectionIds: approvedSectionIds,
        approvedPageNumbers,
      });
      setDetail(verified);
      setReviewState('success');
      setReviewMessage('Record verified. Search and derived outputs will publish a new source revision.');
      queueRemote.reload();
    } catch (error) {
      setReviewState('error');
      setReviewMessage(error instanceof Error ? error.message : 'The record is not ready for verification.');
    }
  };

  return (
    <div className="page-stack import-page">
      <PageHeader
        eyebrow="Import and verification"
        title="Import and verify a thesis."
        introduction="PACS begins after digitization. It preserves a prepared PDF locally, records provenance, and keeps unreviewed text outside search and analytics."
      />

      <DataStateBanner
        state={queueRemote.state}
        error={queueRemote.error}
        onRetry={queueRemote.reload}
      />

      <ol className="workflow-strip" aria-label="PACS import workflow">
        {[
          ['01', 'Local copy', HardDrive],
          ['02', 'Text check', ScanText],
          ['03', 'Human review', ClipboardCheck],
          ['04', 'Verified evidence', ShieldCheck],
        ].map(([number, label, Icon], index) => (
          <li key={String(label)} className={index === 0 ? 'is-current' : ''}>
            <span>{number as string}</span>
            <Icon aria-hidden="true" />
            <strong>{label as string}</strong>
          </li>
        ))}
      </ol>

      <div className="intake-grid">
        <Panel eyebrow="New source" title="Import a prepared PDF" className="intake-panel">
          <form onSubmit={handleImport}>
            <ImportDropzone
              file={file}
              onFile={(nextFile) => {
                setFile(nextFile);
                setPermissionAttested(false);
                setUploadState('idle');
                setUploadMessage(null);
              }}
              disabled={uploadState === 'working'}
            />
            <div className="import-assurances">
              <span>
                <Fingerprint aria-hidden="true" /> SHA-256 duplicate check
              </span>
              <span>
                <HardDrive aria-hidden="true" /> Copied off removable media
              </span>
              <span>
                <FileText aria-hidden="true" /> PDF text only; no OCR
              </span>
            </div>
            <label className="permission-attestation">
              <input
                type="checkbox"
                checked={permissionAttested}
                disabled={uploadState === 'working'}
                onChange={(event) => setPermissionAttested(event.target.checked)}
              />
              <span>
                I confirm this institution is permitted to preserve and use this PDF in the local
                academic repository.
              </span>
            </label>
            <button
              className="button button--primary button--wide"
              type="submit"
              disabled={!file || !permissionAttested || uploadState === 'working'}
            >
              {uploadState === 'working' ? (
                <LoaderCircle className="spin" aria-hidden="true" />
              ) : (
                <FileUp aria-hidden="true" />
              )}
              Copy into PACS
            </button>
            {uploadMessage ? (
              <div
                className={cx('action-message', uploadState === 'error' && 'action-message--error')}
                role={uploadState === 'error' ? 'alert' : 'status'}
              >
                {uploadState === 'success' ? (
                  <Check aria-hidden="true" />
                ) : uploadState === 'working' ? (
                  <LoaderCircle className="spin" aria-hidden="true" />
                ) : (
                  <AlertTriangle aria-hidden="true" />
                )}
                <span>{uploadMessage}</span>
              </div>
            ) : null}
          </form>
          <div className="scope-boundary">
            <AlertTriangle aria-hidden="true" />
            <p>
              <strong>Digitization boundary</strong>
              Image-only PDFs remain viewable but will be marked text unavailable. Scan preparation and
              OCR happen outside PACS.
            </p>
          </div>
        </Panel>

        <Panel
          eyebrow="Review queue"
          title={`${queue.length} awaiting review`}
          className="review-queue-panel"
          action={<DataMarker kind={queueRemote.state === 'demo' ? 'synthetic' : 'real'} compact />}
        >
          {queueRemote.state === 'loading' ? (
            <LoadingBlock label="Opening the curator's tray…" />
          ) : queue.length ? (
            <div className="review-queue" aria-label="Theses awaiting review">
              {queue.map((thesis: ThesisSummary) => (
                <button
                  key={thesis.id}
                  type="button"
                  aria-current={activeSelectedId === thesis.id ? 'true' : undefined}
                  className={cx('review-queue__item', activeSelectedId === thesis.id && 'is-selected')}
                  onClick={() => {
                    if (isDirty && !window.confirm('Discard unsaved review changes and open another record?')) return;
                    setSelectedId(thesis.id);
                    setSearchParams({ review: thesis.id });
                    setReviewMessage(null);
                  }}
                >
                  <span className="review-queue__file">
                    <FileText aria-hidden="true" />
                  </span>
                  <span>
                    <strong>{safeTitle(thesis.title)}</strong>
                    <small>
                      {thesis.year ?? 'Year unavailable'} · imported {formatDate(thesis.updatedAt)}
                    </small>
                  </span>
                  <ArrowRight aria-hidden="true" />
                </button>
              ))}
            </div>
          ) : (
            <EmptyState
              title="The review queue is clear"
              detail="Every imported record is either verified, archived, or waiting for a new source."
            />
          )}
        </Panel>
      </div>

      {activeSelectedId ? (
        <Panel
          eyebrow="Verification"
          title={detail ? safeTitle(detail.title) : 'Opening record…'}
          className="verification-desk"
          action={detail ? <ReviewBadge state={detail.status} /> : null}
        >
          {detailLoading ? (
            <LoadingBlock label="Reading source provenance…" />
          ) : detailError ? (
            <EmptyState kind="search" title="Record could not be opened" detail={detailError} />
          ) : detail ? (
            <>
              <div className="verification-workspace-grid">
                <aside className="verification-source-pane" aria-label="Source PDF inspection">
                  <PdfViewer
                    url={detail.sourceAvailable ? api.pdfUrl(detail.id) : null}
                    label={safeTitle(detail.title)}
                    requestedPage={reviewPdfPage}
                    onPageChange={setReviewPdfPage}
                    unavailableReason="The preserved PDF is unavailable. Do not approve evidence until the source is restored."
                  />
                  {reviewPages.find((page) => page.pageNumber === reviewPdfPage)?.extractedText ? (
                    <details className="approved-text-alternative">
                      <summary>Read extracted text for page {reviewPdfPage}</summary>
                      <p>{reviewPages.find((page) => page.pageNumber === reviewPdfPage)?.extractedText}</p>
                    </details>
                  ) : null}
                </aside>
                <div className="verification-workspace-form">
              <div className="source-ledger">
                <div>
                  <span>Source file</span>
                  <strong>{detail.sourceFileName || 'Filename unavailable'}</strong>
                </div>
                <div>
                  <span>Integrity hash</span>
                  <strong className="mono">{compactHash(detail.sourceHash)}</strong>
                </div>
                <div>
                  <span>Pages</span>
                  <strong>{detail.pageCount ?? 'Not recorded'}</strong>
                </div>
                <div>
                  <span>Permission</span>
                  <strong>{detail.permissionConfirmed ? 'Confirmed' : 'Needs confirmation'}</strong>
                </div>
              </div>

              <form
                className="review-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveReview();
                }}
              >
                <div className="review-form__field review-form__field--wide">
                  <label htmlFor="review-title">Verified title</label>
                  <input
                    id="review-title"
                    value={draft.title}
                    placeholder="Leave blank if the title cannot be verified"
                    onChange={(event) => updateDraft('title', event.target.value)}
                  />
                  <span>Use the title page as evidence. Do not infer a missing title.</span>
                </div>
                <div className="review-form__field">
                  <label htmlFor="review-year">Publication year</label>
                  <input
                    id="review-year"
                    type="number"
                    min="1900"
                    max="2100"
                    value={draft.year}
                    placeholder="Unavailable"
                    onChange={(event) => updateDraft('year', event.target.value)}
                  />
                  <span>Missing is a valid reviewed outcome.</span>
                </div>
                <div className="review-form__field review-form__field--wide">
                  <label htmlFor="review-abstract">Abstract</label>
                  <textarea
                    id="review-abstract"
                    rows={4}
                    value={draft.abstract}
                    placeholder="No verified abstract"
                    onChange={(event) => updateDraft('abstract', event.target.value)}
                  />
                  <label className="section-page-field">
                    <span>Source page</span>
                    <input type="number" min="1" max={detail.pageCount ?? undefined} value={draft.abstractPage} onChange={(event) => updateDraft('abstractPage', event.target.value)} />
                  </label>
                </div>
                <div className="review-form__field">
                  <label htmlFor="review-methodology">Methodology</label>
                  <textarea
                    id="review-methodology"
                    rows={5}
                    value={draft.methodology}
                    placeholder="Unavailable or not yet reviewed"
                    onChange={(event) => updateDraft('methodology', event.target.value)}
                  />
                  <label className="section-page-field">
                    <span>Source page</span>
                    <input type="number" min="1" max={detail.pageCount ?? undefined} value={draft.methodologyPage} onChange={(event) => updateDraft('methodologyPage', event.target.value)} />
                  </label>
                </div>
                <div className="review-form__field">
                  <label htmlFor="review-limitations">Limitations</label>
                  <textarea
                    id="review-limitations"
                    rows={5}
                    value={draft.limitations}
                    placeholder="Unavailable or not yet reviewed"
                    onChange={(event) => updateDraft('limitations', event.target.value)}
                  />
                  <label className="section-page-field">
                    <span>Source page</span>
                    <input type="number" min="1" max={detail.pageCount ?? undefined} value={draft.limitationsPage} onChange={(event) => updateDraft('limitationsPage', event.target.value)} />
                  </label>
                </div>
                <div className="review-form__field review-form__field--wide">
                  <label htmlFor="review-recommendations">Recommendations</label>
                  <textarea
                    id="review-recommendations"
                    rows={4}
                    value={draft.recommendations}
                    placeholder="Unavailable or not yet reviewed"
                    onChange={(event) => updateDraft('recommendations', event.target.value)}
                  />
                  <label className="section-page-field">
                    <span>Source page</span>
                    <input type="number" min="1" max={detail.pageCount ?? undefined} value={draft.recommendationsPage} onChange={(event) => updateDraft('recommendationsPage', event.target.value)} />
                  </label>
                </div>
                <div className="verification-summary">
                  <div>
                    <ClipboardCheck aria-hidden="true" />
                    <span>
                      <strong>{unresolvedCount} unresolved section decisions</strong>
                      Values must be verified or explicitly unavailable before promotion.
                    </span>
                  </div>
                  <div className="verification-summary__actions">
                    <button
                      className="button button--secondary"
                      type="submit"
                      disabled={reviewState === 'working'}
                    >
                      <Save aria-hidden="true" /> Save decisions
                    </button>
                    <button
                      className="button button--primary"
                      type="button"
                      disabled={reviewState === 'working'}
                      onClick={() => void verifyRecord()}
                    >
                      <CheckCircle2 aria-hidden="true" /> Verify record
                    </button>
                  </div>
                </div>
              </form>
              <section className="evidence-approval" aria-labelledby="evidence-approval-title">
                <div className="evidence-approval__heading">
                  <div>
                    <p className="section-kicker">Source approval</p>
                    <h3 id="evidence-approval-title">Select evidence inspected against the PDF</h3>
                  </div>
                  <span>{approvedSectionIds.length + approvedPageNumbers.length} selected</span>
                </div>
                <p>
                  Verification requires at least one non-empty section or searchable page that you
                  personally checked in the preserved source.
                </p>
                <div className="evidence-approval__list">
                  {detail.sections
                    .filter((section) => section.id && section.text)
                    .map((section) => (
                      <div className="evidence-approval__item" key={section.id}>
                        <label>
                          <input
                            type="checkbox"
                            checked={approvedSectionIds.includes(section.id!)}
                            disabled={!section.pageFrom}
                            onChange={(event) =>
                              setApprovedSectionIds((current) =>
                                event.target.checked
                                  ? [...current, section.id!]
                                  : current.filter((id) => id !== section.id),
                              )
                            }
                          />
                          <span>
                            <strong>{section.label ?? section.kind.replaceAll('_', ' ')}</strong>
                            <small>
                              {section.pageFrom ? `Source page ${section.pageFrom} · ` : 'Source page required · '}
                              {section.text?.slice(0, 150)}
                            </small>
                          </span>
                        </label>
                        {section.pageFrom ? (
                          <button className="text-button" type="button" onClick={() => setReviewPdfPage(section.pageFrom!)}>
                            View page {section.pageFrom}
                          </button>
                        ) : null}
                      </div>
                    ))}
                  {reviewPages
                    .filter((page) => page.extractedText)
                    .map((page) => (
                      <div className="evidence-approval__item" key={page.id}>
                        <label>
                          <input
                            type="checkbox"
                            checked={approvedPageNumbers.includes(page.pageNumber)}
                            onChange={(event) =>
                              setApprovedPageNumbers((current) =>
                                event.target.checked
                                  ? [...current, page.pageNumber]
                                  : current.filter((number) => number !== page.pageNumber),
                              )
                            }
                          />
                          <span>
                            <strong>Searchable page {page.pageNumber}</strong>
                            <small>{page.extractedText?.slice(0, 150)}</small>
                          </span>
                        </label>
                        <button className="text-button" type="button" onClick={() => setReviewPdfPage(page.pageNumber)}>
                          View page {page.pageNumber}
                        </button>
                      </div>
                    ))}
                  {!detail.sections.some((section) => section.id && section.text) &&
                  !reviewPages.some((page) => page.extractedText) ? (
                    <p className="evidence-approval__empty">
                      No searchable evidence is available. Keep this record unverified until a
                      reviewable section can be entered with source provenance.
                    </p>
                  ) : null}
                </div>
              </section>
              {reviewMessage ? (
                <div
                  className={cx('action-message', reviewState === 'error' && 'action-message--error')}
                  role={reviewState === 'error' ? 'alert' : 'status'}
                >
                  {reviewState === 'success' ? (
                    <Check aria-hidden="true" />
                  ) : reviewState === 'working' ? (
                    <LoaderCircle className="spin" aria-hidden="true" />
                  ) : (
                    <AlertTriangle aria-hidden="true" />
                  )}
                  <span>{reviewMessage}</span>
                </div>
              ) : null}
              <div className="verification-foot">
                <ShieldCheck aria-hidden="true" />
                <p>
                  Verification records a human decision; it does not claim that extracted text is a perfect
                  transcription. Open the original source whenever academic meaning is uncertain.
                </p>
                <Link className="text-button" to={`/theses/${encodeURIComponent(detail.id)}`}>
                  Open full folio <ArrowRight aria-hidden="true" />
                </Link>
              </div>
              {verificationHistory.length ? (
                <section className="verification-history" aria-labelledby="verification-history-title">
                  <h3 id="verification-history-title">Verification history</h3>
                  <ol>
                    {verificationHistory.map((event) => (
                      <li key={event.id}>
                        <strong>{event.action.replaceAll('_', ' ')}</strong>
                        <span>Revision {event.thesisRevision} · {formatDate(event.createdAt)}</span>
                        {event.reviewer ? <small>Reviewer: {event.reviewer}</small> : null}
                        {event.note ? <p>{event.note}</p> : null}
                      </li>
                    ))}
                  </ol>
                </section>
              ) : null}
                </div>
              </div>
            </>
          ) : null}
        </Panel>
      ) : null}
    </div>
  );
}
