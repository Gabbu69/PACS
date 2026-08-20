import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  FileQuestion,
  LoaderCircle,
  Minus,
  Plus,
  RotateCcw,
} from 'lucide-react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { cx, EmptyState } from './ui';

interface PdfViewerProps {
  url?: string | null;
  label: string;
  requestedPage?: number | null;
  onPageChange?: (page: number) => void;
  unavailableReason?: string;
}

export default function PdfViewer({
  url,
  label,
  requestedPage,
  onPageChange,
  unavailableReason,
}: PdfViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(Math.max(1, requestedPage ?? 1));
  const [pageCount, setPageCount] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [stageWidth, setStageWidth] = useState(720);
  const [loading, setLoading] = useState(Boolean(url));
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const measure = () => setStageWidth(Math.max(280, stage.clientWidth - 32));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  const visiblePage = requestedPage && requestedPage >= 1
    ? Math.min(requestedPage, pageCount || requestedPage)
    : Math.min(page, pageCount || page);

  useEffect(() => {
    if (!url) {
      return undefined;
    }

    let active = true;
    let loadedDocument: PDFDocumentProxy | null = null;
    let loadingTask: ReturnType<(typeof import('pdfjs-dist'))['getDocument']> | null = null;
    queueMicrotask(() => {
      if (!active) return;
      setLoading(true);
      setError(null);
    });

    void import('pdfjs-dist')
      .then(async (pdfjs) => {
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        loadingTask = pdfjs.getDocument({
          url,
          disableAutoFetch: true,
          disableStream: false,
        });
        loadedDocument = await loadingTask.promise;
        if (!active) {
          await loadingTask.destroy();
          return;
        }
        setDocument(loadedDocument);
        setPageCount(loadedDocument.numPages);
        setPage((current) => Math.min(Math.max(1, current), loadedDocument?.numPages ?? 1));
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setError(reason instanceof Error ? reason.message : 'The local PDF could not be opened.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (loadingTask) void loadingTask.destroy();
    };
  }, [url]);

  useEffect(() => {
    if (!document || !canvasRef.current) return undefined;
    let active = true;
    let renderTask: RenderTask | null = null;
    setRendering(true);

    void document
      .getPage(visiblePage)
      .then((pdfPage) => {
        if (!active || !canvasRef.current) return;
        const natural = pdfPage.getViewport({ scale: 1 });
        const fitScale = Math.min(1.45, stageWidth / natural.width);
        const viewport = pdfPage.getViewport({ scale: fitScale * zoom });
        const canvas = canvasRef.current;
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error('Canvas rendering is not available in this browser.');
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * pixelRatio);
        canvas.height = Math.floor(viewport.height * pixelRatio);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        renderTask = pdfPage.render({
          canvas,
          canvasContext: context,
          viewport,
          transform: pixelRatio === 1 ? undefined : [pixelRatio, 0, 0, pixelRatio, 0, 0],
        });
        return renderTask.promise;
      })
      .catch((reason: unknown) => {
        if (!active || (reason instanceof Error && reason.name === 'RenderingCancelledException')) return;
        setError(reason instanceof Error ? reason.message : 'This page could not be rendered.');
      })
      .finally(() => {
        if (active) setRendering(false);
      });

    return () => {
      active = false;
      renderTask?.cancel();
    };
  }, [document, stageWidth, visiblePage, zoom]);

  const changePage = (next: number) => {
    const clamped = Math.min(Math.max(1, next), pageCount || 1);
    setPage(clamped);
    onPageChange?.(clamped);
  };

  if (!url) {
    return (
      <div className="pdf-viewer pdf-viewer--empty">
        <EmptyState
          kind="insufficient"
          title="No local source PDF to render"
          detail={
            unavailableReason ??
            'This record does not expose a permitted source file. Structured text remains secondary evidence.'
          }
        />
      </div>
    );
  }

  return (
    <div className="pdf-viewer">
      <div className="pdf-toolbar">
        <div className="pdf-toolbar__pages">
          <button
            className="icon-button icon-button--small"
            type="button"
            aria-label="Previous PDF page"
            disabled={visiblePage <= 1 || loading}
            onClick={() => changePage(visiblePage - 1)}
          >
            <ArrowLeft aria-hidden="true" />
          </button>
          <label>
            <span className="sr-only">PDF page</span>
            <input
              type="number"
              min="1"
              max={pageCount || 1}
              value={visiblePage}
              onChange={(event) => changePage(Number(event.target.value) || 1)}
            />
            <span>of {pageCount || '—'}</span>
          </label>
          <button
            className="icon-button icon-button--small"
            type="button"
            aria-label="Next PDF page"
            disabled={visiblePage >= pageCount || loading}
            onClick={() => changePage(visiblePage + 1)}
          >
            <ArrowRight aria-hidden="true" />
          </button>
        </div>
        <div className="pdf-toolbar__zoom">
          <button
            className="icon-button icon-button--small"
            type="button"
            aria-label="Zoom out"
            disabled={zoom <= 0.75}
            onClick={() => setZoom((current) => Math.max(0.75, current - 0.25))}
          >
            <Minus aria-hidden="true" />
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button
            className="icon-button icon-button--small"
            type="button"
            aria-label="Zoom in"
            disabled={zoom >= 1.75}
            onClick={() => setZoom((current) => Math.min(1.75, current + 0.25))}
          >
            <Plus aria-hidden="true" />
          </button>
          <button
            className="icon-button icon-button--small"
            type="button"
            aria-label="Reset zoom"
            onClick={() => setZoom(1)}
          >
            <RotateCcw aria-hidden="true" />
          </button>
        </div>
        <a
          className="button button--quiet button--small pdf-toolbar__open"
          href={url}
          target="_blank"
          rel="noreferrer"
        >
          <ExternalLink aria-hidden="true" /> Open source
        </a>
      </div>

      <div className="pdf-stage" ref={stageRef} aria-busy={loading || rendering}>
        {loading ? (
          <div className="pdf-stage__message" role="status">
            <LoaderCircle className="spin" aria-hidden="true" /> Loading local PDF…
          </div>
        ) : error ? (
          <div className="pdf-stage__message pdf-stage__message--error" role="alert">
            <FileQuestion aria-hidden="true" />
            <span>
              <strong>PDF preview unavailable</strong>
              {error}
            </span>
          </div>
        ) : null}
        <canvas
          ref={canvasRef}
          className={cx((loading || error) && 'is-hidden')}
          role="img"
          aria-label={`${label}, PDF page ${visiblePage}`}
        />
        {rendering && !loading ? <span className="pdf-rendering-note">Rendering page {visiblePage}…</span> : null}
      </div>
    </div>
  );
}
