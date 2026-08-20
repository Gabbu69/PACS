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
import { Link } from 'react-router-dom';
import { api, normalizeThesisList } from '../lib/api';
import { demoReviewDetail, demoTheses } from '../lib/demo';
import { compactHash, formatBytes, formatDate, safeTitle } from '../lib/format';
import type { ReviewSourcePage, ThesisDetail, ThesisSummary } from '../lib/types';
import { useRemoteData } from '../hooks/useRemoteData';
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
}

const emptyDraft: ReviewDraft = {
  title: '',
  year: '',
  abstract: '',
  methodology: '',
  limitations: '',
  recommendations: '',
};

function draftFromDetail(detail: ThesisDetail | null): ReviewDraft {
  if (!detail) return emptyDraft;
  const section = (kind: string) => detail.sections.find((item) => item.kind === kind)?.text ?? '';
  return {
    title: detail.title ?? '',
    year: detail.year ? String(detail.year) : '',
    abstract: section('abstract') || detail.abstract || '',
    methodology: section('methodology'),
    limitations: section('limitations'),
    recommendations: section('recommendations'),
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
  const queueRemote = useRemoteData({
    load: (signal) => api.getTheses({ reviewState: 'needs_review', pageSize: 30 }, signal),
    demo: demoTheses.filter((thesis) => thesis.status === 'needs_review'),
    isEmpty: (value) => normalizeThesisList(value).length === 0,
  });
  const queue = normalizeThesisList(queueRemote.data);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ThesisDetail | null>(null);
  const [reviewPages, setReviewPages] = useState<ReviewSourcePage[]>([]);
  const [approvedSectionIds, setApprovedSectionIds] = useState<string[]>([]);
  const [approvedPageNumbers, setApprovedPageNumbers] = useState<number[]>([]);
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
        setApprovedSectionIds([]);
        setApprovedPageNumbers([]);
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
        title: draft.title || null,
        year: draft.year ? Number(draft.year) : null,
        abstract: draft.abstract || null,
        methodology: draft.methodology || null,
        limitations: draft.limitations || null,
        recommendations: draft.recommendations || null,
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
        eyebrow="Intake room · source preservation"
        title="Copy first. Interpret carefully. Verify before use."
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
          eyebrow="Curator's tray"
          title={`${queue.length} awaiting review`}
          className="review-queue-panel"
          action={<DataMarker kind={queueRemote.state === 'demo' ? 'synthetic' : 'real'} compact />}
        >
          {queueRemote.state === 'loading' ? (
            <LoadingBlock label="Opening the curator's tray…" />
          ) : queue.length ? (
            <div className="review-queue" role="listbox" aria-label="Theses awaiting review">
              {queue.map((thesis: ThesisSummary) => (
                <button
                  key={thesis.id}
                  type="button"
                  role="option"
                  aria-selected={activeSelectedId === thesis.id}
                  className={cx('review-queue__item', activeSelectedId === thesis.id && 'is-selected')}
                  onClick={() => {
                    setSelectedId(thesis.id);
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
              title="The review tray is clear"
              detail="Every imported record is either verified, archived, or waiting for a new source."
            />
          )}
        </Panel>
      </div>

      {activeSelectedId ? (
        <Panel
          eyebrow="Verification desk"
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
                      <label key={section.id}>
                        <input
                          type="checkbox"
                          checked={approvedSectionIds.includes(section.id!)}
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
                            {section.pageFrom ? `Source page ${section.pageFrom} · ` : ''}
                            {section.text?.slice(0, 150)}
                          </small>
                        </span>
                      </label>
                    ))}
                  {reviewPages
                    .filter((page) => page.extractedText)
                    .map((page) => (
                      <label key={page.id}>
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
            </>
          ) : null}
        </Panel>
      ) : null}
    </div>
  );
}
