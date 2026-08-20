import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ApiErrorEnvelope } from '../shared/api.js';

export interface ErrorLocation {
  offset: number;
  line: number;
  column: number;
  length?: number;
}

export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly field?: string;
  readonly location?: ErrorLocation;

  constructor(
    status: number,
    code: string,
    message: string,
    options: { field?: string; location?: ErrorLocation; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.field = options.field;
    this.location = options.location;
  }
}

export function assertFound<T>(value: T | undefined | null, message = 'Resource not found.'): T {
  if (value === undefined || value === null) {
    throw new AppError(404, 'NOT_FOUND', message);
  }
  return value;
}

export function errorMiddleware(
  error: unknown,
  _request: Request,
  response: Response<ApiErrorEnvelope>,
  _next: NextFunction,
): void {
  void _next;
  if (error instanceof AppError) {
    response.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.field ? { field: error.field } : {}),
        ...(error.location ? { location: error.location } : {}),
      },
    });
    return;
  }

  const message = error instanceof Error ? error.message : 'Unexpected server error.';
  console.error(error);
  response.status(500).json({ error: { code: 'INTERNAL_ERROR', message } });
}

export function asyncRoute(
  handler: (request: Request, response: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (request, response, next) => {
    void handler(request, response, next).catch(next);
  };
}
