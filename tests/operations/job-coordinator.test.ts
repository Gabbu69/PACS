import { describe, expect, it } from 'vitest';
import { JobCoordinator } from '../../src/server/jobs/coordinator.js';

describe('heavy job coordinator', () => {
  it('rejects overlap with JOB_BUSY and clears its state after completion', async () => {
    const jobs = new JobCoordinator();
    let release: (() => void) | undefined;
    const first = jobs.run('ETL refresh', () => new Promise<void>((resolve) => { release = resolve; }));
    expect(jobs.status().active?.kind).toBe('ETL refresh');
    await expect(jobs.run('backup creation', () => undefined)).rejects.toMatchObject({
      code: 'JOB_BUSY',
      status: 409,
    });
    release?.();
    await first;
    expect(jobs.status()).toEqual({ active: null });
  });

  it('clears its state when a job fails', async () => {
    const jobs = new JobCoordinator();
    await expect(jobs.run('search repair', () => { throw new Error('forced failure'); })).rejects.toThrow('forced failure');
    expect(jobs.status()).toEqual({ active: null });
  });
});
