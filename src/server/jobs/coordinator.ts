import { AppError } from '../errors.js';

export class JobCoordinator {
  private active: { kind: string; startedAt: string } | null = null;

  status(): { active: null | { kind: string; startedAt: string } } {
    return { active: this.active ? { ...this.active } : null };
  }

  async run<T>(kind: string, operation: () => Promise<T> | T): Promise<T> {
    if (this.active) {
      throw new AppError(
        409,
        'JOB_BUSY',
        `PACS is currently running ${this.active.kind}. Wait for it to finish, then retry ${kind}.`,
        { cause: { activeJob: this.active.kind, startedAt: this.active.startedAt } },
      );
    }
    this.active = { kind, startedAt: new Date().toISOString() };
    try {
      return await operation();
    } finally {
      this.active = null;
    }
  }
}
