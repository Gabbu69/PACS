/* eslint-disable react-refresh/only-export-components */
import type { ReactNode } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  CircleDashed,
  Database,
  FileQuestion,
  Inbox,
  LoaderCircle,
  RefreshCw,
  SearchX,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { RemoteState } from '../hooks/useRemoteData';
import type { CorpusKind, FreshnessState, ReviewState } from '../lib/types';

export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}

export function PageHeader({
  eyebrow,
  title,
  introduction,
  actions,
  variant = 'compact',
  trustLine,
}: {
  eyebrow: string;
  title: string;
  introduction: string;
  actions?: ReactNode;
  variant?: 'centered' | 'compact';
  trustLine?: ReactNode;
}) {
  return (
    <header className={cx('page-header', `page-header--${variant}`)}>
      <div className="page-header__copy">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="page-header__intro">{introduction}</p>
      </div>
      {actions ? <div className="page-header__actions">{actions}</div> : null}
      {trustLine ? <div className="page-header__trust">{trustLine}</div> : null}
    </header>
  );
}

export function Panel({
  title,
  eyebrow,
  action,
  children,
  className,
  id,
  ariaLabel,
  tone = 'plain',
}: {
  title?: string;
  eyebrow?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
  ariaLabel?: string;
  tone?: 'plain' | 'mint' | 'dark';
}) {
  return (
    <section
      className={cx('paper-panel', `paper-panel--${tone}`, className)}
      id={id}
      aria-label={ariaLabel}
    >
      {title || eyebrow || action ? (
        <div className="paper-panel__heading">
          <div>
            {eyebrow ? <p className="section-kicker">{eyebrow}</p> : null}
            {title ? <h2>{title}</h2> : null}
          </div>
          {action ? <div className="paper-panel__action">{action}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function DataMarker({
  kind,
  compact = false,
}: {
  kind: CorpusKind;
  compact?: boolean;
}) {
  const isDemo = kind === 'synthetic' || kind === 'demo';
  const label =
    kind === 'real'
      ? 'Permitted corpus'
      : isDemo
        ? 'Demo corpus'
        : 'Corpus not identified';
  return (
    <span
      className={cx('data-marker', `data-marker--${kind}`, compact && 'data-marker--compact')}
      aria-label={isDemo ? 'Synthetic demo corpus' : undefined}
    >
      {kind === 'real' ? <ShieldCheck aria-hidden="true" /> : kind === 'unknown' ? <CircleDashed aria-hidden="true" /> : null}
      {label}
    </span>
  );
}

const reviewLabels: Record<ReviewState, string> = {
  imported: 'Imported',
  needs_review: 'Needs review',
  verified: 'Verified',
  archived: 'Archived',
  unavailable: 'Unavailable',
};

export function ReviewBadge({ state }: { state: ReviewState }) {
  return <span className={cx('review-badge', `review-badge--${state}`)}>{reviewLabels[state]}</span>;
}

export function FreshnessBadge({ state }: { state: FreshnessState }) {
  const label =
    state === 'current'
      ? 'Current'
      : state === 'stale'
        ? 'Refresh needed'
        : state === 'never_run'
          ? 'Not built'
          : 'Unknown';
  return <span className={cx('freshness-badge', `freshness-badge--${state}`)}>{label}</span>;
}

export function DataStateBanner({
  state,
  error,
  onRetry,
}: {
  state: RemoteState;
  error?: string | null;
  onRetry?: () => void;
}) {
  if (state === 'ready' || state === 'empty' || state === 'loading') return null;

  if (state === 'demo') {
    return (
      <div className="state-banner state-banner--demo" role="status">
        <Sparkles aria-hidden="true" />
        <div>
          <strong>Synthetic demonstration preview</strong>
          <span>{error ?? 'The local API is unavailable.'} No real thesis data is represented here.</span>
        </div>
        {onRetry ? (
          <button className="button button--quiet button--small" type="button" onClick={onRetry}>
            <RefreshCw aria-hidden="true" /> Retry local service
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="state-banner state-banner--error" role="alert">
      <AlertTriangle aria-hidden="true" />
      <div>
        <strong>Local service unavailable</strong>
        <span>{error ?? 'PACS could not load this record.'}</span>
      </div>
      {onRetry ? (
        <button className="button button--quiet button--small" type="button" onClick={onRetry}>
          <RefreshCw aria-hidden="true" /> Try again
        </button>
      ) : null}
    </div>
  );
}

export function LoadingBlock({ label = 'Opening the local archive…' }: { label?: string }) {
  return (
    <div className="loading-block" role="status" aria-live="polite">
      <LoaderCircle className="spin" aria-hidden="true" />
      <span>{label}</span>
      <div className="loading-lines" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  detail,
  action,
  kind = 'empty',
}: {
  title: string;
  detail: string;
  action?: ReactNode;
  kind?: 'empty' | 'search' | 'insufficient' | 'archive';
}) {
  const Icon =
    kind === 'search'
      ? SearchX
      : kind === 'insufficient'
        ? FileQuestion
        : kind === 'archive'
          ? Archive
          : Inbox;
  return (
    <div className={cx('empty-state', `empty-state--${kind}`)}>
      <span className="empty-state__icon">
        <Icon aria-hidden="true" />
      </span>
      <h3>{title}</h3>
      <p>{detail}</p>
      {action ? <div className="empty-state__action">{action}</div> : null}
    </div>
  );
}

export function StatBlock({
  label,
  value,
  note,
  tone = 'ink',
}: {
  label: string;
  value: ReactNode;
  note?: string;
  tone?: 'ink' | 'teal' | 'ochre' | 'plum';
}) {
  return (
    <div className={cx('stat-block', `stat-block--${tone}`)}>
      <span>{label}</span>
      <strong>{value}</strong>
      {note ? <small>{note}</small> : null}
    </div>
  );
}

export function RevisionRail({
  label,
  revision,
  state,
}: {
  label: string;
  revision: number | null | undefined;
  state: FreshnessState;
}) {
  return (
    <div className="revision-rail">
      <span className="revision-rail__icon">
        {state === 'current' ? (
          <Check aria-hidden="true" />
        ) : state === 'stale' ? (
          <RefreshCw aria-hidden="true" />
        ) : (
          <CircleDashed aria-hidden="true" />
        )}
      </span>
      <div>
        <span>{label}</span>
        <strong>{revision === null || revision === undefined ? 'No revision' : `r${revision}`}</strong>
      </div>
      <FreshnessBadge state={state} />
    </div>
  );
}

export function EvidenceQuote({
  excerpt,
  section,
  page,
  onOpen,
}: {
  excerpt: string | null | undefined;
  section?: string | null;
  page?: number | null;
  onOpen?: () => void;
}) {
  return (
    <figure className="evidence-quote">
      <blockquote>{excerpt?.trim() || 'No excerpt is available for this evidence item.'}</blockquote>
      <figcaption>
        <span>
          {section || 'Source evidence'}
          {page ? ` · page ${page}` : ' · page not recorded'}
        </span>
        {onOpen ? (
          <button type="button" className="text-button" onClick={onOpen}>
            Open evidence
          </button>
        ) : null}
      </figcaption>
    </figure>
  );
}

export function QualityMark({
  status,
  label,
  detail,
}: {
  status: 'passed' | 'failed' | 'warning' | 'unknown';
  label: string;
  detail?: string;
}) {
  return (
    <div className={cx('quality-mark', `quality-mark--${status}`)}>
      <span className="quality-mark__symbol">
        {status === 'passed' ? (
          <Check aria-hidden="true" />
        ) : status === 'warning' || status === 'failed' ? (
          <AlertTriangle aria-hidden="true" />
        ) : (
          <Database aria-hidden="true" />
        )}
      </span>
      <div>
        <strong>{label}</strong>
        {detail ? <span>{detail}</span> : null}
      </div>
    </div>
  );
}
