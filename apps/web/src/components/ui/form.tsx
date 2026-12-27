import { useState, type FormEvent, type ReactNode } from 'react';
import type { z } from 'zod';
import { ApiError } from '@/lib/api';

/**
 * Form state for a contract schema. The same rules run here and in the API; the API's field errors appear in the same places.
 * Values stay as typed when saving fails.
 */
export function useForm<S extends z.ZodType, V extends Record<string, string>>(schema: S, initial: V, toInput: (values: V) => unknown, save: (input: z.output<S>, set: (values: Partial<V>) => void) => Promise<unknown>) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage('');
    const parsed = schema.safeParse(toInput(values));
    if (!parsed.success) return setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message]).reverse()));
    setErrors({});
    setBusy(true);
    try {
      await save(parsed.data, (next) => setValues((v) => ({ ...v, ...next })));
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setErrors(Object.fromEntries(error.problem.errors.map((e) => [e.path, e.message])));
      if (!error.problem.errors.length) setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };
  return {
    values, errors, message, busy, submit, setValues,
    bind: (name: keyof V & string) => ({
      name, value: values[name], error: errors[name],
      onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [name]: e.target.value })),
    }),
  };
}

export function FormError({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="rounded-control border border-danger/50 bg-danger/10 px-3 py-2 text-danger">{children}</p> : null;
}
