import { FormEvent, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  Check,
  Database,
  FileArchive,
  FileCheck2,
  FileKey2,
  FolderLock,
  HardDrive,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
  Save,
  Server,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import {
  DataMarker,
  DataStateBanner,
  EmptyState,
  LoadingBlock,
  PageHeader,
  Panel,
  QualityMark,
  cx,
} from '../components/ui';
import { api } from '../lib/api';
import { demoBackups, demoSettings, demoSystemStatus } from '../lib/demo';
import { compactHash, formatBytes, formatDate } from '../lib/format';
import type { BackupRecord, SystemSettings, SystemStatus } from '../lib/types';
import { useRemoteData } from '../hooks/useRemoteData';

interface SettingsDeskData {
  status: SystemStatus;
  settings: SystemSettings;
  backups: BackupRecord[];
}

const demoDesk: SettingsDeskData = {
  status: demoSystemStatus,
  settings: demoSettings,
  backups: demoBackups,
};

export default function SettingsBackupPage() {
  const remote = useRemoteData<SettingsDeskData>({
    load: async (signal) => {
      const [status, settings, backups] = await Promise.all([
        api.getSystemStatus(signal),
        api.getSettings(signal),
        api.getBackups(signal),
      ]);
      return { status, settings, backups: Array.isArray(backups) ? backups : [] };
    },
    demo: demoDesk,
    isEmpty: () => false,
  });
  const data = remote.data;
  const [draft, setDraft] = useState<SystemSettings | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'working' | 'success' | 'error'>('idle');
  const [backupState, setBackupState] = useState<'idle' | 'working' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);

  const displayedSettings = draft ?? data?.settings ?? demoSettings;
  const updateDraft = (changes: Partial<SystemSettings>) => {
    setDraft({ ...displayedSettings, ...changes });
  };

  const saveSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaveState('working');
    setMessage('Saving local desk preferences…');
    if (remote.state === 'demo') {
      setSaveState('success');
      setMessage('Preview only: synthetic settings were not written.');
      return;
    }
    try {
      const saved = await api.updateSettings({
        corpusLabel: displayedSettings.corpusLabel,
        defaultPageSize: Number(displayedSettings.defaultPageSize),
      });
      setDraft(saved);
      setSaveState('success');
      setMessage('Local settings saved. Offline and loopback boundaries remain fixed.');
    } catch (error) {
      setSaveState('error');
      setMessage(error instanceof Error ? error.message : 'Settings could not be saved.');
    }
  };

  const createBackup = async () => {
    setBackupState('working');
    setMessage('Creating a consistent local snapshot and checking its manifest…');
    if (remote.state === 'demo') {
      setBackupState('success');
      setMessage('Preview only: no synthetic backup files were created.');
      return;
    }
    try {
      const backup = await api.createBackup();
      setBackupState('success');
      setMessage(`Backup ${backup.id} created and added to the local ledger.`);
      remote.reload();
    } catch (error) {
      setBackupState('error');
      setMessage(error instanceof Error ? error.message : 'The backup could not be created.');
    }
  };

  const actionIsError = saveState === 'error' || backupState === 'error';

  return (
    <div className="page-stack settings-page">
      <PageHeader
        eyebrow="Local administration · preservation"
        title="Keep the desk private, portable, and recoverable."
        introduction="Inspect the localhost boundary, label the corpus honestly, and create verified local backups of databases, source PDFs, and their manifest."
        actions={
          <button
            className="button button--primary"
            type="button"
            disabled={backupState === 'working'}
            onClick={() => void createBackup()}
          >
            {backupState === 'working' ? (
              <LoaderCircle className="spin" aria-hidden="true" />
            ) : (
              <FileArchive aria-hidden="true" />
            )}
            Create local backup
          </button>
        }
      />

      <DataStateBanner state={remote.state} error={remote.error} onRetry={remote.reload} />

      {message ? (
        <div className={cx('action-message', actionIsError && 'action-message--error')} role={actionIsError ? 'alert' : 'status'}>
          {saveState === 'working' || backupState === 'working' ? (
            <LoaderCircle className="spin" aria-hidden="true" />
          ) : actionIsError ? (
            <AlertTriangle aria-hidden="true" />
          ) : (
            <Check aria-hidden="true" />
          )}
          <span>{message}</span>
        </div>
      ) : null}

      {remote.state === 'loading' ? (
        <LoadingBlock label="Reading local configuration and backup manifests…" />
      ) : data ? (
        <>
          <section className="local-boundary" aria-labelledby="local-boundary-title">
            <div className="local-boundary__seal">
              <WifiOff aria-hidden="true" />
              <span>Offline runtime</span>
            </div>
            <div>
              <p className="section-kicker">Network boundary</p>
              <h2 id="local-boundary-title">Loopback only. No cloud dependency.</h2>
              <p>
                PACS serves the research desk at {data.status.bindAddress || data.settings.bindAddress || '127.0.0.1'}.
                Normal operation does not require a remote database, CDN, analytics service, or external API.
              </p>
            </div>
            <div className="local-boundary__marks">
              <QualityMark
                status={data.status.offlineReady ? 'passed' : 'warning'}
                label={data.status.offlineReady ? 'Offline-ready reported' : 'Offline readiness not confirmed'}
                detail="Verify again with Wi-Fi disabled before defense."
              />
              <QualityMark
                status={data.status.bindAddress === '127.0.0.1' ? 'passed' : 'warning'}
                label="Local bind address"
                detail={data.status.bindAddress || 'Not reported'}
              />
            </div>
          </section>

          <div className="settings-grid">
            <Panel
              eyebrow="Desk preferences"
              title="Corpus and resource limits"
              action={<DataMarker kind={data.settings.corpusKind ?? data.status.corpusKind ?? 'unknown'} compact />}
            >
              <form className="settings-form" onSubmit={saveSettings}>
                <label>
                  <span>Corpus label</span>
                  <input
                    value={displayedSettings.corpusLabel ?? ''}
                    onChange={(event) => updateDraft({ corpusLabel: event.target.value })}
                    placeholder="Describe this permitted corpus"
                  />
                  <small>Displayed beside every real or synthetic dataset marker.</small>
                </label>
                <div className="settings-form__row">
                  <label>
                    <span>Maximum PDF size</span>
                    <span className="number-suffix">
                      <input
                        type="number"
                        min="5"
                        max="250"
                        value={displayedSettings.maxPdfMegabytes ?? ''}
                        placeholder="Not reported"
                        disabled
                        aria-label="Maximum PDF size fixed by local configuration"
                      />
                      <i>MB</i>
                    </span>
                    <small>Set in local configuration; restart required to change it.</small>
                  </label>
                  <label>
                    <span>Repository page size</span>
                    <input
                      type="number"
                      min="10"
                      max="50"
                      value={displayedSettings.defaultPageSize ?? 20}
                      onChange={(event) =>
                        updateDraft({ defaultPageSize: Number(event.target.value) })
                      }
                    />
                    <small>Paginated to keep the browser light.</small>
                  </label>
                </div>
                <div className="fixed-boundaries">
                  <div>
                    <LockKeyhole aria-hidden="true" />
                    <span>
                      <strong>Fixed loopback binding</strong>
                      {displayedSettings.bindAddress ?? '127.0.0.1'} · not editable in the UI
                    </span>
                  </div>
                  <div>
                    <ShieldCheck aria-hidden="true" />
                    <span>
                      <strong>Offline-only production assets</strong>
                      Local fonts, scripts, styles, and APIs
                    </span>
                  </div>
                </div>
                <button className="button button--secondary" type="submit" disabled={saveState === 'working'}>
                  <Save aria-hidden="true" /> Save preferences
                </button>
              </form>
            </Panel>

            <Panel eyebrow="Storage map" title="Local evidence paths" action={<HardDrive aria-hidden="true" />}>
              <div className="storage-map">
                <div>
                  <Database aria-hidden="true" />
                  <span>
                    <small>Operational records</small>
                    <strong className="mono">{displayedSettings.dataDirectory ?? 'data/'}</strong>
                  </span>
                </div>
                <div>
                  <FileKey2 aria-hidden="true" />
                  <span>
                    <small>Authoritative PDF copies</small>
                    <strong className="mono">{displayedSettings.storageDirectory ?? 'storage/theses/'}</strong>
                  </span>
                </div>
                <div>
                  <FolderLock aria-hidden="true" />
                  <span>
                    <small>Recovery packages</small>
                    <strong className="mono">{displayedSettings.backupDirectory ?? 'backups/'}</strong>
                  </span>
                </div>
              </div>
              <aside className="path-safety-note">
                <Server aria-hidden="true" />
                <p>
                  Database paths stay local. Source PDFs are not served from the public frontend directory;
                  the API resolves allowlisted record IDs under the configured storage root.
                </p>
              </aside>
            </Panel>
          </div>

          <Panel
            className="backup-ledger-panel"
            eyebrow="Preservation ledger"
            title="Verified local backups"
            action={
              <button
                className="button button--secondary button--small"
                type="button"
                onClick={() => void createBackup()}
                disabled={backupState === 'working'}
              >
                <RefreshCw aria-hidden="true" /> New snapshot
              </button>
            }
          >
            <div className="backup-package-map">
              <span>
                <Database aria-hidden="true" /> Operational DB
              </span>
              <i>+</i>
              <span>
                <Database aria-hidden="true" /> Data mart
              </span>
              <i>+</i>
              <span>
                <FileKey2 aria-hidden="true" /> Source PDFs
              </span>
              <i>+</i>
              <span>
                <FileCheck2 aria-hidden="true" /> Hash manifest
              </span>
            </div>

            {data.backups.length ? (
              <div className="backup-table-wrap">
                <table className="backup-table">
                  <thead>
                    <tr>
                      <th scope="col">Backup package</th>
                      <th scope="col">Created</th>
                      <th scope="col">Contents</th>
                      <th scope="col">Manifest</th>
                      <th scope="col">State</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.backups.map((backup) => (
                      <tr key={backup.id}>
                        <td data-label="Backup package">
                          <FileArchive aria-hidden="true" />
                          <span>
                            <strong>{backup.id}</strong>
                            <small>{backup.location || 'Location not reported'}</small>
                          </span>
                        </td>
                        <td data-label="Created">{formatDate(backup.createdAt)}</td>
                        <td data-label="Contents">
                          {backup.thesisCount ?? '—'} theses · {formatBytes(backup.sizeBytes)}
                        </td>
                        <td data-label="Manifest" className="mono">{compactHash(backup.manifestHash)}</td>
                        <td data-label="State">
                          <span className={cx('backup-state', `backup-state--${backup.status ?? 'unknown'}`)}>
                            {backup.status === 'verified' ? <Check aria-hidden="true" /> : <AlertTriangle aria-hidden="true" />}
                            {backup.status ?? 'unknown'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                kind="archive"
                title="No local backup exists"
                detail="Create a consistent snapshot before importing a real corpus or demonstrating restore procedures."
                action={
                  <button className="button button--primary" type="button" onClick={() => void createBackup()}>
                    Create first backup
                  </button>
                }
              />
            )}
          </Panel>

          <aside className="restore-boundary">
            <ArchiveRestore aria-hidden="true" />
            <div>
              <strong>Restore is deliberately guarded</strong>
              <p>
                A restore replaces active local data. Perform it only while PACS is stopped, after manifest
                verification and a pre-restore safety copy. The settings screen does not provide a one-click
                destructive restore.
              </p>
            </div>
          </aside>
        </>
      ) : null}
    </div>
  );
}
