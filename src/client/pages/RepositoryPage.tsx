import { FormEvent, useEffect, useMemo, useState } from 'react';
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
import type { SearchFacets, ThesisPage, ThesisSummary } from '../lib/types';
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
  const evidencePage = thesis.evidenceRef?.pageStart ?? thesis.matchedPage;
  const detailUrl = evidencePage
    ? `/theses/${encodeURIComponent(thesis.id)}?page=${evidencePage}`
    : `/theses/${encodeURIComponent(thesis.id)}`;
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
          <Link to={detailUrl}>{safeTitle(thesis.title)}</Link>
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
          {evidencePage ? <span className="page-tag">Evidence p. {evidencePage}</span> : null}
          {thesis.matchedTerms?.length ? (
            <span className="tag">Matched: {thesis.matchedTerms.join(' · ')}</span>
          ) : null}
        </div>
      </div>
      <Link
        className="catalog-record__open"
        to={detailUrl}
        aria-label={`Open ${safeTitle(thesis.title)}`}
      >
        <BookOpen aria-hidden="true" />
        <span>Open thesis</span>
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
  const [program, setProgram] = useState('');
  const [topic, setTopic] = useState('');
  const [method, setMethod] = useState('');
  const [technology, setTechnology] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  useEffect(() => {
    const controller = new AbortController();
    void api
      .getSettings(controller.signal)
      .then((settings) => setPageSize(settings.defaultPageSize ?? 20))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  const facetsRemote = useRemoteData<SearchFacets>({
    load: (signal) => api.getSearchFacets(signal),
    demo: {
      years: [...new Set(demoTheses.flatMap((thesis) => (thesis.year ? [thesis.year] : [])))].sort(
        (left, right) => right - left,
      ),
      programs: [...new Set(demoTheses.flatMap((thesis) => (thesis.program ? [thesis.program] : [])))],
      topics: [...new Set(demoTheses.flatMap((thesis) => thesis.topics ?? []))],
      methods: [...new Set(demoTheses.flatMap((thesis) => thesis.methods ?? []))],
      technologies: [...new Set(demoTheses.flatMap((thesis) => thesis.technologies ?? []))],
    },
  });

  const remote = useRemoteData<ThesisPage>({
    load: (signal) => {
      if (query) {
        return api.search(
          {
            query,
            year: year ? Number(year) : undefined,
            program: program || undefined,
            topic: topic || undefined,
            method: method || undefined,
            technology: technology || undefined,
            limit: pageSize,
            offset: (page - 1) * pageSize,
          },
          signal,
        );
      }
      return api.getTheses(
        {
          status: status === 'needs_review' ? undefined : status,
          reviewState: status === 'needs_review' ? 'needs_review' : undefined,
          year: year ? Number(year) : undefined,
          program: program || undefined,
          topic: topic || undefined,
          method: method || undefined,
          technology: technology || undefined,
          page,
          pageSize,
        },
        signal,
      );
    },
    demo: {
      items: demoTheses,
      meta: { page: 1, pageSize, total: demoTheses.length, totalPages: 1, corpusRevision: null },
    },
    isEmpty: (value) => value.items.length === 0,
    dependencies: [query, status, year, program, topic, method, technology, page, pageSize],
  });

  const records = useMemo(() => {
    const source = normalizeThesisList(remote.data);
    if (remote.state !== 'demo') return source;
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
      const matchesProgram = !program || thesis.program === program;
      const matchesTopic = !topic || thesis.topics?.includes(topic);
      const matchesMethod = !method || thesis.methods?.includes(method);
      const matchesTechnology = !technology || thesis.technologies?.includes(technology);
      return (
        matchesText &&
        matchesStatus &&
        matchesYear &&
        matchesProgram &&
        matchesTopic &&
        matchesMethod &&
        matchesTechnology
      );
    });
  }, [method, program, query, remote.data, remote.state, status, technology, topic, year]);

  const pagination = remote.data?.meta ?? {
    page,
    pageSize,
    total: records.length,
    totalPages: 1,
    corpusRevision: null,
  };
  const facets = facetsRemote.data;

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setStatus('');
    setPage(1);
    setQuery(draftQuery.trim());
  };

  const resetFilters = () => {
    setDraftQuery('');
    setQuery('');
    setStatus('');
    setYear('');
    setProgram('');
    setTopic('');
    setMethod('');
    setTechnology('');
    setPage(1);
  };

  const hasFilters = Boolean(query || status || year || program || topic || method || technology);

  return (
    <div className="page-stack repository-page">
      <PageHeader
        eyebrow="Repository"
        title="Search verified research."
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
            <select
              value={status}
              disabled={Boolean(query)}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
            >
              <option value="">All records</option>
              <option value="verified">Verified only</option>
              <option value="needs_review">Needs review</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <label>
            <span>Publication year</span>
            <select
              value={year}
              onChange={(event) => {
                setYear(event.target.value);
                setPage(1);
              }}
            >
              <option value="">Any year</option>
              {facets?.years.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label>
            <span>Program</span>
            <select value={program} onChange={(event) => { setProgram(event.target.value); setPage(1); }}>
              <option value="">Any program</option>
              {facets?.programs.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <label>
            <span>Topic</span>
            <select value={topic} onChange={(event) => { setTopic(event.target.value); setPage(1); }}>
              <option value="">Any topic</option>
              {facets?.topics.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <label>
            <span>Method</span>
            <select value={method} onChange={(event) => { setMethod(event.target.value); setPage(1); }}>
              <option value="">Any method</option>
              {facets?.methods.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <label>
            <span>Technology</span>
            <select value={technology} onChange={(event) => { setTechnology(event.target.value); setPage(1); }}>
              <option value="">Any technology</option>
              {facets?.technologies.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <button className="button button--quiet button--small" type="button" onClick={resetFilters}>
            <RotateCcw aria-hidden="true" /> Clear
          </button>
        </div>
      </Panel>

      <div className="results-heading" aria-live="polite">
        <div>
          <p className="section-kicker">Search results</p>
          <h2>{remote.state === 'loading' ? 'Reading the index…' : `${pagination.total} record${pagination.total === 1 ? '' : 's'}`}</h2>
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

      {remote.state !== 'loading' && pagination.totalPages > 1 ? (
        <nav className="pagination" aria-label="Repository pages">
          <button
            className="button button--secondary"
            type="button"
            disabled={pagination.page <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            Previous
          </button>
          <span>
            Page <strong>{pagination.page}</strong> of <strong>{pagination.totalPages}</strong>
          </span>
          <button
            className="button button--secondary"
            type="button"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => setPage((current) => Math.min(pagination.totalPages, current + 1))}
          >
            Next
          </button>
        </nav>
      ) : null}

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
