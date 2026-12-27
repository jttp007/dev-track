import type { z } from 'zod';

export interface FieldProblem { path: string; message: string }

/** An expected failure with a stable code. Anything else that is thrown becomes a 500 without details. */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors: FieldProblem[];
  constructor(status: number, code: string, title: string, errors: FieldProblem[] = []) {
    super(title);
    this.status = status;
    this.code = code;
    this.errors = errors;
  }
}

export const notFound = (what: string) => new AppError(404, 'not_found', `${what} not found`);
export const forbidden = () => new AppError(403, 'forbidden', 'Your role does not allow this');
export const versionConflict = () => new AppError(409, 'version_conflict', 'This record changed since you opened it');
export const invalidTransition = (title: string) => new AppError(409, 'invalid_transition', title);
export const invalidField = (path: string, message: string) => new AppError(422, 'validation_failed', 'Check the highlighted fields', [{ path, message }]);
export const fromZod = (error: z.ZodError, status: 400 | 422) =>
  new AppError(status, status === 400 ? 'invalid_request' : 'validation_failed', status === 400 ? 'The request is not valid' : 'Check the highlighted fields',
    error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
