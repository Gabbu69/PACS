import { FormEvent, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Filter,
  FolderSearch,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { api, normalizeThesisList } from '../lib/api';
import { demoTheses } from '../lib/demo';
import { safeTitle } from '../lib/format';
import type { ThesisSummary } from '../lib/types';
import { useRemoteData } from '../hooks/useRemoteData';
import {
  DataMarker,
  DataStateBanner,
  EmptyState,
  LoadingBlock,
  PageHeader,
  Panel,
  ReviewBadge,
} from '../components/ui';

function RecordCard({ thesis }: { thesis: ThesisSummary }) {
  return (
    <article className="catalog-record">
      <div className="catalog-record__rail" aria-hidden="true">
        <span>{thesis.year ?? '—'}</span>
        <i />
      </div>
      <div className="catalog-record__body">
        <div className="catalog-record__topline">
          <ReviewBadge state={thesis.status} />
          <DataMarker kind={thesis.corpusKind ?? 'unknown'} compact />
          {typeof thesis.score === 'number' ? (
            <span className="rank-note">BM25 rank {Math.abs(thesis.score).toFixed(3)}</span>
          ) : null}
        </div>
        <h2>
          <Link to={`/theses/${encodeURIComponent(thesis.id)}`}>{safeTitle(thesis.title)}</Link>
        </h2>
        <p className="catalog-record__byline">
          {thesis.authors.length ? thesis.authors.join(', ') : 'Author unavailable'}
          <span aria-hidden="true">·</span>
          {thesis.program || 'Program unavailable'}
        </p>
        {thesis.excerpt ? (
          <p className="catalog-record__excerpt">
            <span>{thesis.matchedSection || 'Matched evidence'}</span>
            “{thesis.excerpt}”
          </p>
        ) : (
          <p className="catalog-record__excerpt catalog-record__excerpt--missing">
            No approved search excerpt is available for this record.
          </p>
        )}
        <div className="tag-row" aria-label="Research concepts">
          {[...(thesis.topics ?? []), ...(thesis.methods ?? [])].slice(0, 4).map((tag) => (
            <span className="tag" key={tag}>
              {tag}
            </span>
          ))}
          {thesis.matchedPage ? <span className="page-tag">Evidence p. {thesis.matchedPage}</span> : null}
        </div>
      </div>
      <Link
        className="catalog-record__open"
        to={`/theses/${encodeURIComponent(thesis.id)}`}
        aria-label={`Open ${safeTitle(thesis.title)}`}
      >
        <BookOpen aria-hidden="true" />
        <span>Open folio</span>
        <ArrowRight aria-hidden="true" />
      </Link>
    </article>
  );
}

export default function RepositoryPage() {
  const [draftQuery, setDraftQuery] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [year, setYear] = useState('');

  const remote = useRemoteData({
    load: (signal) => {
      if (query) {
        return api.search(
          { query, year: year ? Number(year) : undefined, limit: 20, offset: 0 },
          signal,
        );
      }
      return api.getTheses(
        {
          status: status === 'needs_review' ? undefined : status,
          reviewState: status === 'needs_review' ? 'needs_review' : undefined,
          year: year ? Number(year) : undefined,
          page: 1,
          pageSize: 20,
        },
        signal,
      );
    },
    demo: demoTheses,
    isEmpty: (value) => normalizeThesisList(value).length === 0,
    dependencies: [query, status, year],
  });

  const records = useMemo(() => {
    const source = normalizeThesisList(remote.data);
    if (remote.state !== 'demo') {
      return status ? source.filter((thesis) => thesis.status === status) : source;
    }
    const normalizedQuery = query.trim().toLowerCase();
    return source.filter((thesis) => {
      const matchesText =
        !normalizedQuery ||
        [
          thesis.title,
          thesis.abstract,
          thesis.excerpt,
          ...thesis.authors,
          ...(thesis.topics ?? []),
          ...(thesis.methods ?? []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(normalizedQuery);
      const matchesStatus = !status || thesis.status === status;
      const matchesYear = !year || thesis.year === Number(year);
      return matchesText && matchesStatus && matchesYear;
    });
  }, [query, remote.data, remote.state, status, year]);

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setQuery(draftQuery.trim());
  };

  const resetFilters = () => {
    setDraftQuery('');
    setQuery('');
    setStatus('');
    setYear('');
  };

  const hasFilters = Boolean(query || status || year);

  return (
    <div className="page-stack repository-page">
      <PageHeader
        eyebrow="Repository · verified evidence search"
        title="Find the source, not just the title."
        introduction="Search approved thesis text with ranked retrieval, then follow each match to its reviewed section and source page."
        actions={
          <Link className="button button--primary" to="/import">
            Import prepared PDF
          </Link>
        }
      />

      <DataStateBanner state={remote.state} error={remote.error} onRetry={remote.reload} />

      <Panel className="search-desk" ariaLabel="Repository search">
        <form className="search-form" onSubmit={handleSearch}>
          <label className="search-field">
            <span className="sr-only">Search verified research</span>
            <Search aria-hidden="true" />
            <input
              type="search"
              value={draftQuery}
              onChange={(event) => setDraftQuery(event.target.value)}
              placeholder="Search a title, problem, method, limitation, or recommendation…"
              autoComplete="off"
            />
            <kbd>Enter</kbd>
          </label>
          <button className="button button--primary" type="submit">
            <FolderSearch aria-hidden="true" /> Search evidence
          </button>
        </form>

        <div className="filter-strip">
          <span className="filter-strip__label">
            <SlidersHorizontal aria-hidden="true" /> Filters
          </span>
          <label>
            <span>Review state</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">All records</option>
              <option value="verified">Verified only</option>
              <option value="needs_review">Needs review</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <label>
            <span>Publication year</span>
            <input
              inputMode="numeric"
              min="1900"
              max="2100"
              placeholder="Any year"
              type="number"
              value={year}
              onChange={(event) => setYear(event.target.value)}
            />
          </label>
          <button className="button button--quiet button--small" type="button" onClick={resetFilters}>
            <RotateCcw aria-hidden="true" /> Clear
          </button>
        </div>
      </Panel>

      <div className="results-heading" aria-live="polite">
        <div>
          <p className="section-kicker">Archive catalog</p>
          <h2>{remote.state === 'loading' ? 'Reading the index…' : `${records.length} record${records.length === 1 ? '' : 's'}`}</h2>
        </div>
        <div className="results-heading__legend">
          <CheckCircle2 aria-hidden="true" />
          <span>Only approved segments enter ranked search</span>
        </div>
      </div>

      {remote.state === 'loading' ? (
        <LoadingBlock label="Searching the local FTS5 index…" />
      ) : records.length ? (
        <div className="catalog-list">
          {records.map((thesis) => (
            <RecordCard key={thesis.id} thesis={thesis} />
          ))}
        </div>
      ) : (
        <Panel>
          <EmptyState
            kind={hasFilters ? 'search' : 'archive'}
            title={hasFilters ? 'No verified evidence matched' : 'The repository is empty'}
            detail={
              hasFilters
                ? 'Try a broader phrase or clear a filter. Missing and unreviewed text is intentionally absent from search.'
                : 'Import a permitted prepared PDF, then complete human verification before it becomes searchable.'
            }
            action={
              hasFilters ? (
                <button className="button button--secondary" type="button" onClick={resetFilters}>
                  <Filter aria-hidden="true" /> Clear filters
                </button>
              ) : (
                <Link className="button button--primary" to="/import">
                  Import first thesis
                </Link>
              )
            }
          />
        </Panel>
      )}

      <aside className="method-note">
        <strong>How ranking works</strong>
        <p>
          PACS uses SQLite FTS5 with BM25-style ranking over curator-approved page text and verified
          structured sections. Scores support retrieval; they are not quality grades.
        </p>
      </aside>
    </div>
  );
}
