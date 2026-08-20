import { KeyboardEvent, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Braces,
  Check,
  ChevronRight,
  Code2,
  FileJson2,
  Fingerprint,
  ListTree,
  LoaderCircle,
  Play,
  Route,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  DataMarker,
  EmptyState,
  PageHeader,
  Panel,
  ReviewBadge,
  cx,
} from '../components/ui';
import { ApiError, api } from '../lib/api';
import { demoPqlResult } from '../lib/demo';
import { safeTitle } from '../lib/format';
import type { PqlResult } from '../lib/types';

const initialQuery =
  'FIND RESEARCH\nWHERE year >= 2023\nAND TEXT MATCHES "offline"\nSORT BY relevance\nLIMIT 10';

const examples = [
  {
    label: 'Recent offline studies',
    query:
      'FIND RESEARCH\nWHERE year >= 2023\nAND TEXT MATCHES "offline"\nSORT BY relevance\nLIMIT 10',
  },
  {
    label: 'Method evidence',
    query:
      'FIND RESEARCH\nWHERE methodology CONTAINS "descriptive"\nSORT BY year DESC\nLIMIT 15',
  },
  {
    label: 'Recurring recommendations',
    query:
      'FIND RESEARCH\nWHERE TEXT MATCHES "future evaluation"\nAND recommendation CONTAINS "future evaluation"\nSORT BY relevance\nLIMIT 10',
  },
] as const;

const pipeline = [
  { label: 'Lexer', detail: 'tokens + positions', icon: ScanSearch },
  { label: 'Parser', detail: 'grammar + AST', icon: ListTree },
  { label: 'Semantics', detail: 'typed field rules', icon: Check },
  { label: 'Plan', detail: 'whitelisted operations', icon: Route },
  { label: 'Interpret', detail: 'prepared execution', icon: Play },
] as const;

function JsonNotebook({ value }: { value: unknown }) {
  if (value === null || value === undefined) {
    return <span className="code-empty">No structure was returned.</span>;
  }
  return <pre>{JSON.stringify(value, null, 2)}</pre>;
}

export default function PqlWorkbenchPage() {
  const [query, setQuery] = useState(initialQuery);
  const [result, setResult] = useState<PqlResult | null>(null);
  const [state, setState] = useState<'idle' | 'working' | 'ready' | 'demo' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [activeInspector, setActiveInspector] = useState<'tokens' | 'ast' | 'plan'>('tokens');

  const execute = async () => {
    if (!query.trim()) {
      setState('error');
      setError('Enter a PQL query before execution.');
      return;
    }
    setState('working');
    setError(null);
    try {
      setResult(await api.executePql(query));
      setState('ready');
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'The local PQL interpreter is unavailable.';
      if (reason instanceof ApiError && reason.status === 0) {
        setResult({ ...demoPqlResult, query });
        setState('demo');
        setError(`${message} The output below is a synthetic pipeline illustration; your query was not executed.`);
      } else {
        setResult(null);
        setState('error');
        setError(message);
      }
    }
  };

  const handleEditorKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      void execute();
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      const target = event.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const next = `${query.slice(0, start)}  ${query.slice(end)}`;
      setQuery(next);
      requestAnimationFrame(() => target.setSelectionRange(start + 2, start + 2));
    }
  };

  const rows = Array.isArray(result?.rows) ? result.rows : [];
  const diagnostics = Array.isArray(result?.diagnostics) ? result.diagnostics : [];

  return (
    <div className="page-stack pql-page">
      <PageHeader
        eyebrow="PQL workbench · bounded query interpreter"
        title="Write a research question the system can explain."
        introduction="PQL turns a small, readable research query into tokens, a syntax tree, semantic checks, a whitelisted plan, and parameterized local execution."
        actions={
          <Link className="button button--quiet" to="/repository">
            Graphical search <ArrowRight aria-hidden="true" />
          </Link>
        }
      />

      <div className="pql-pipeline" aria-label="PQL compiler and interpreter pipeline">
        {pipeline.map((stage, index) => {
          const Icon = stage.icon;
          return (
            <div key={stage.label}>
              <span className="pql-pipeline__number">{String(index + 1).padStart(2, '0')}</span>
              <Icon aria-hidden="true" />
              <span>
                <strong>{stage.label}</strong>
                <small>{stage.detail}</small>
              </span>
              {index < pipeline.length - 1 ? <ChevronRight aria-hidden="true" /> : null}
            </div>
          );
        })}
      </div>

      {state === 'demo' ? (
        <div className="state-banner state-banner--demo" role="status">
          <Sparkles aria-hidden="true" />
          <div>
            <strong>Synthetic pipeline illustration</strong>
            <span>{error}</span>
          </div>
          <DataMarker kind="synthetic" compact />
        </div>
      ) : state === 'ready' && diagnostics.length ? (
        <div className="state-banner state-banner--error" role="alert">
          <AlertTriangle aria-hidden="true" />
          <div>
            <strong>Query rejected before execution</strong>
            <span>
              {diagnostics[0].message}
              {diagnostics[0].line
                ? ` Line ${diagnostics[0].line}, column ${diagnostics[0].column ?? '—'}.`
                : ''}
            </span>
          </div>
        </div>
      ) : state === 'error' && error ? (
        <div className="state-banner state-banner--error" role="alert">
          <AlertTriangle aria-hidden="true" />
          <div>
            <strong>Query could not run</strong>
            <span>{error}</span>
          </div>
        </div>
      ) : null}

      <div className="pql-workspace">
        <Panel
          className="query-editor-panel"
          eyebrow="Input desk"
          title="PQL editor"
          action={<span className="shortcut-note">Ctrl + Enter to run</span>}
        >
          <div className="query-editor">
            <div className="query-editor__gutter" aria-hidden="true">
              {query.split('\n').map((_, index) => <span key={`line-${index + 1}`}>{index + 1}</span>)}
            </div>
            <label className="query-editor__input">
              <span className="sr-only">PQL query</span>
              <textarea
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setResult(null);
                  setState('idle');
                  setError(null);
                }}
                onKeyDown={handleEditorKeyDown}
                spellCheck={false}
                rows={10}
                aria-describedby="pql-editor-help"
              />
            </label>
          </div>
          <div className="editor-footer" id="pql-editor-help">
            <span>
              <ShieldCheck aria-hidden="true" /> Read-only research queries · no SQL or code execution
            </span>
            <button
              className="button button--primary"
              type="button"
              disabled={state === 'working'}
              onClick={() => void execute()}
            >
              {state === 'working' ? (
                <LoaderCircle className="spin" aria-hidden="true" />
              ) : (
                <Play aria-hidden="true" />
              )}
              Run through interpreter
            </button>
          </div>

          <div className="query-examples">
            <span>Try a reproducible query</span>
            <div>
              {examples.map((example) => (
                <button
                  type="button"
                  key={example.label}
                  onClick={() => {
                    setQuery(example.query);
                    setState('idle');
                    setResult(null);
                    setError(null);
                  }}
                >
                  {example.label}
                </button>
              ))}
            </div>
          </div>
        </Panel>

        <aside className="grammar-card" aria-labelledby="grammar-card-title">
          <div>
            <Braces aria-hidden="true" />
            <span>
              <small>PQL version 1</small>
              <strong id="grammar-card-title">Small by design</strong>
            </span>
          </div>
          <dl>
            <div>
              <dt>Begin</dt>
              <dd className="mono">FIND RESEARCH</dd>
            </div>
            <div>
              <dt>Text operator</dt>
              <dd className="mono">TEXT MATCHES · CONTAINS</dd>
            </div>
            <div>
              <dt>Logic</dt>
              <dd className="mono">AND · OR · ( )</dd>
            </div>
            <div>
              <dt>Sort</dt>
              <dd className="mono">relevance · year · title</dd>
            </div>
            <div>
              <dt>Result limit</dt>
              <dd className="mono">1–100</dd>
            </div>
          </dl>
          <p>
            Unsupported fields, invalid operators, arbitrary SQL, JavaScript, shell, and filesystem syntax
            are rejected before execution.
          </p>
        </aside>
      </div>

      <Panel
        className="interpreter-output"
        eyebrow="Transparent execution"
        title="Interpreter notebook"
        action={
          result ? (
            <span className="execution-stamp">
              <Fingerprint aria-hidden="true" /> corpus r{result.corpusRevision ?? '—'} ·{' '}
              {result.durationMs === null || result.durationMs === undefined
                ? 'time not measured'
                : `${result.durationMs.toFixed(1)} ms`}
            </span>
          ) : null
        }
      >
        {!result && state !== 'working' ? (
          <EmptyState
            kind="archive"
            title="No interpreter trace yet"
            detail="Run a PQL query to inspect tokens, syntax structure, the safe query plan, diagnostics, and results."
          />
        ) : state === 'working' ? (
          <div className="interpreter-loading" role="status">
            <LoaderCircle className="spin" aria-hidden="true" />
            <div>
              <strong>Interpreting bounded research syntax</strong>
              <span>Lexer → parser → semantics → plan → prepared execution</span>
            </div>
          </div>
        ) : result ? (
          <>
            <div className="inspector-tabs" role="tablist" aria-label="PQL interpreter output">
              <button
                type="button"
                role="tab"
                aria-selected={activeInspector === 'tokens'}
                className={cx(activeInspector === 'tokens' && 'is-active')}
                onClick={() => setActiveInspector('tokens')}
              >
                <Code2 aria-hidden="true" /> Tokens
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeInspector === 'ast'}
                className={cx(activeInspector === 'ast' && 'is-active')}
                onClick={() => setActiveInspector('ast')}
              >
                <FileJson2 aria-hidden="true" /> AST
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeInspector === 'plan'}
                className={cx(activeInspector === 'plan' && 'is-active')}
                onClick={() => setActiveInspector('plan')}
              >
                <Route aria-hidden="true" /> Safe plan
              </button>
            </div>

            <div className="inspector-sheet" role="tabpanel" tabIndex={0}>
              {activeInspector === 'tokens' ? (
                result.tokens?.length ? (
                  <div className="token-table" role="table" aria-label="PQL tokens">
                    <div role="row" className="token-table__head">
                      <span role="columnheader">Kind</span>
                      <span role="columnheader">Lexeme</span>
                      <span role="columnheader">Position</span>
                    </div>
                    {result.tokens.map((token, index) => (
                      <div role="row" key={`${token.kind}-${index}`}>
                        <span role="cell">{token.kind}</span>
                        <code role="cell">{token.lexeme}</code>
                        <span role="cell">
                          {token.line ?? '—'}:{token.column ?? '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <span className="code-empty">No tokens were returned.</span>
                )
              ) : activeInspector === 'ast' ? (
                <JsonNotebook value={result.ast} />
              ) : (
                <JsonNotebook value={result.plan} />
              )}
            </div>

            {diagnostics.length ? (
              <div className="diagnostics" role="alert">
                <h3>
                  <AlertTriangle aria-hidden="true" /> {diagnostics.length} diagnostic
                  {diagnostics.length === 1 ? '' : 's'}
                </h3>
                {diagnostics.map((diagnostic, index) => (
                  <div key={`${diagnostic.message}-${index}`}>
                    <span>{diagnostic.code ?? diagnostic.stage ?? 'query'}</span>
                    <strong>{diagnostic.message}</strong>
                    <small>
                      line {diagnostic.line ?? '—'}, column {diagnostic.column ?? '—'}
                      {diagnostic.hint ? ` · ${diagnostic.hint}` : ''}
                    </small>
                  </div>
                ))}
              </div>
            ) : (
              <div className="diagnostics diagnostics--clear">
                <Check aria-hidden="true" />
                <span>Lexer, parser, and semantic validation returned no diagnostics.</span>
              </div>
            )}

            <div className="pql-results-heading">
              <div>
                <p className="section-kicker">Prepared result set</p>
                <h3>{rows.length} research record{rows.length === 1 ? '' : 's'}</h3>
              </div>
              <span>Limit {result.limitedTo ?? 'not reported'}</span>
            </div>

            {rows.length ? (
              <div className="pql-result-list">
                {rows.map((row, index) => (
                  <article key={row.id}>
                    <span className="pql-result-list__rank">{String(index + 1).padStart(2, '0')}</span>
                    <div>
                      <ReviewBadge state={row.status} />
                      <h4>{safeTitle(row.title)}</h4>
                      <p>{row.year ?? 'Year unavailable'} · {row.program || 'Program unavailable'}</p>
                      {row.excerpt ? <blockquote>“{row.excerpt}”</blockquote> : null}
                    </div>
                    <Link className="icon-button" to={`/theses/${encodeURIComponent(row.id)}`} aria-label={`Open ${safeTitle(row.title)}`}>
                      <ArrowRight aria-hidden="true" />
                    </Link>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState
                kind="search"
                title={diagnostics.length ? 'Query stopped before execution' : 'Valid query, empty result'}
                detail={
                  diagnostics.length
                    ? 'Resolve the located diagnostic above, then run the query again. No synthetic or real result rows were substituted.'
                    : 'The interpreter completed safely, but no verified record met every predicate.'
                }
              />
            )}
          </>
        ) : null}
      </Panel>

      <aside className="pql-security-note">
        <TerminalSquare aria-hidden="true" />
        <div>
          <strong>Interpreter boundary</strong>
          <p>
            PQL values become typed plan parameters. They are never evaluated as SQL, JavaScript, shell,
            or filesystem instructions, and every result remains read-only.
          </p>
        </div>
      </aside>
    </div>
  );
}
