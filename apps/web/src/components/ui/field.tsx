import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

interface Common { label: string; hint?: ReactNode; error?: string; hideLabel?: boolean }

function Wrap({ id, label, hint, error, hideLabel, children }: Common & { id: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'mb-1.5 block text-[13px] font-medium text-muted'}>{label}</label>
      {children}
      {error ? <p id={`${id}-note`} className="mt-1.5 text-[13px] text-danger">{error}</p> : hint && <p id={`${id}-note`} className="mt-1.5 text-[13px] text-muted">{hint}</p>}
    </div>
  );
}
const describe = (id: string, p: Common) => ({ id, 'aria-invalid': p.error ? true : undefined, 'aria-describedby': p.error || p.hint ? `${id}-note` : undefined });

export function Input({ label, hint, error, hideLabel, className = '', ...rest }: Common & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const common = { label, hint, error, hideLabel };
  return <Wrap id={id} {...common}><input {...describe(id, common)} className={`control ${className}`} {...rest} /></Wrap>;
}

export function Textarea({ label, hint, error, hideLabel, className = '', rows = 4, ...rest }: Common & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  const common = { label, hint, error, hideLabel };
  return <Wrap id={id} {...common}><textarea {...describe(id, common)} rows={rows} className={`control ${className}`} {...rest} /></Wrap>;
}

export type Option = readonly [value: string, label: string];
export function Select({ label, hint, error, hideLabel, options, className = '', ...rest }: Common & SelectHTMLAttributes<HTMLSelectElement> & { options: readonly Option[] }) {
  const id = useId();
  const common = { label, hint, error, hideLabel };
  return (
    <Wrap id={id} {...common}>
      <select {...describe(id, common)} className={`control ${className}`} {...rest}>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </Wrap>
  );
}
export const optionsOf = <K extends string>(labels: Record<K, string>) => Object.entries(labels) as [K, string][];
