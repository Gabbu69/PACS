import { ChangeEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  FlaskConical,
  LoaderCircle,
  Play,
} from 'lucide-react';
import { api } from '../lib/api';
import type { EvaluationJudgmentSet, EvaluationRunSummary } from '../lib/types';
import { formatDate, formatPercent } from '../lib/format';
import { DataMarker, PageHeader, Panel } from '../components/ui';

function starterJudgments(corpusKind: 'real' | 'synthetic', corpusRevision: number): EvaluationJudgmentSet {
  return {
    corpusKind,
    corpusRevision,
    searchQueries: [
      {
        id: 'Q1',
        query: 'replace with an adviser-approved search query',
        relevantThesisIds: [],
      },
    ],
    relatedPairs: [],
  };
}

export default function EvaluationWorkbenchPage() {
  const [judgmentText, setJudgmentText] = useState('');
  const [result, setResult] = useState<EvaluationRunSummary | null>(null);
  const [state, setState] = useState<'loading' | 'idle' | 'working' | 'error'>('loading');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void api
      .getSystemStatus(controller.signal)
      .then((status) => {
        const kind = status.corpusKind === 'synthetic' ? 'synthetic' : 'real';
        const revision = status.revisions?.corpus ?? 0;
        setJudgmentText(JSON.stringify(starterJudgments(kind, revision), null, 2));
        setState('idle');
      })
      .catch((error: unknown) => {
        setState('error');
        setMessage(error instanceof Error ? error.message : 'The local status could not be read.');
      });
    return () => controller.abort();
  }, []);

  const loadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 512 * 1024) {
      setState('error');
      setMessage('Judgment files are limited to 512 KiB.');
      return;
    }
    setJudgmentText(await file.text());
    setResult(null);
    setState('idle');
    setMessage(`Loaded ${file.name}. No evaluation has run yet.`);
  };

  const run = async () => {
    let judgments: EvaluationJudgmentSet;
    try {
      judgments = JSON.parse(judgmentText) as EvaluationJudgmentSet;
    } catch {
      setState('error');
      setMessage('The judgment set is not valid JSON.');
      return;
    }
    setState('working');
    setMessage('Running deterministic rankings against the frozen local corpus…');
    setResult(null);
    try {
      const completed = await api.runEvaluation(judgments);
      setResult(completed);
      setState('idle');
      setMessage('Evaluation completed and its raw artifacts were saved locally.');
    } catch (error) {
      setState('error');
      setMessage(error instanceof Error ? error.message : 'The evaluation failed safely.');
    }
  };

  return (
    <div className="page-stack evaluation-page">
      <PageHeader
        eyebrow="Offline evaluation"
        title="Measure retrieval before making claims."
        introduction="Run adviser-approved relevance judgments against one frozen corpus revision. PACS records raw rankings, exact evidence references, algorithm versions, and Precision@K without changing the thesis collection."
        trustLine={<>Local artifacts only · thresholds must be registered before results are viewed</>}
      />

      {message ? (
        <div className={`action-message${state === 'error' ? ' action-message--error' : ''}`} role={state === 'error' ? 'alert' : 'status'}>
          {state === 'working' || state === 'loading' ? <LoaderCircle className="spin" aria-hidden="true" /> : state === 'error' ? <AlertTriangle aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
          <span>{message}</span>
        </div>
      ) : null}

      <div className="evaluation-grid">
        <Panel eyebrow="Frozen judgment set" title="Adviser-approved input" action={<FileJson aria-hidden="true" />}>
          <label className="field-stack" htmlFor="evaluation-json">
            <span>Judgments JSON</span>
            <textarea
              id="evaluation-json"
              className="evaluation-editor"
              value={judgmentText}
              onChange={(event) => setJudgmentText(event.target.value)}
              spellCheck={false}
              disabled={state === 'working' || state === 'loading'}
            />
          </label>
          <div className="button-row">
            <label className="button button--secondary" htmlFor="judgment-file">
              <FileJson aria-hidden="true" /> Load JSON
            </label>
            <input
              className="sr-only"
              id="judgment-file"
              type="file"
              accept="application/json,.json"
              onChange={(event) => void loadFile(event)}
            />
            <button className="button button--primary" type="button" disabled={state === 'working' || state === 'loading'} onClick={() => void run()}>
              {state === 'working' ? <LoaderCircle className="spin" aria-hidden="true" /> : <Play aria-hidden="true" />}
              Run frozen evaluation
            </button>
          </div>
        </Panel>

        <Panel tone="mint" eyebrow="Evaluation boundary" title="What this run proves" action={<FlaskConical aria-hidden="true" />}>
          <ul className="plain-list">
            <li>Precision numerators and examined-result counts remain visible.</li>
            <li>The corpus revision must match exactly or the run is rejected.</li>
            <li>Raw ranking rows retain matched evidence IDs and segment types.</li>
            <li>Synthetic runs demonstrate function, not institutional effectiveness.</li>
          </ul>
        </Panel>
      </div>

      {result ? (
        <Panel eyebrow="Completed run" title={`Evaluation ${result.id.slice(0, 8)}`} action={<DataMarker kind={result.corpusKind} compact />}>
          <div className="evaluation-metrics" aria-label="Precision at K results">
            {(Object.entries(result.metrics) as Array<[keyof EvaluationRunSummary['metrics'], EvaluationRunSummary['metrics']['p1']]>).map(([key, metric]) => (
              <article key={key}>
                <span>{key.toUpperCase()}</span>
                <strong>{metric.value === null ? '—' : formatPercent(metric.value)}</strong>
                <small>{metric.relevant} relevant / {metric.examined} examined</small>
              </article>
            ))}
          </div>
          <dl className="technical-ledger">
            <div><dt>Corpus revision</dt><dd>{result.corpusRevision}</dd></div>
            <div><dt>Corpus manifest</dt><dd><code>{result.corpusManifestSha256}</code></dd></div>
            <div><dt>Commit</dt><dd><code>{result.commitSha}</code></dd></div>
            <div><dt>Completed</dt><dd>{formatDate(result.createdAt)}</dd></div>
          </dl>
          <div className="button-row">
            <a className="button button--secondary" href={api.evaluationArtifactUrl(result.id, 'json')} download>
              <Download aria-hidden="true" /> Download full JSON
            </a>
            <a className="button button--secondary" href={api.evaluationArtifactUrl(result.id, 'csv')} download>
              <Download aria-hidden="true" /> Download raw rankings CSV
            </a>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
