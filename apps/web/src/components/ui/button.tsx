import { LoaderCircle, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes } from 'react';
import { Link, type LinkProps } from 'react-router';

const variants = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover',
  secondary: 'border border-border-strong text-text hover:bg-raised',
  ghost: 'text-muted hover:bg-raised hover:text-text',
  danger: 'border border-danger text-danger hover:bg-danger hover:text-on-primary',
};
const base = 'inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-medium whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50';
const sizes = { md: 'h-9 px-3.5 text-sm', sm: 'h-8 px-2.5 text-[13px]' };

interface Look { variant?: keyof typeof variants; size?: keyof typeof sizes; icon?: LucideIcon }

export function Button({ variant = 'secondary', size = 'md', icon: Icon, busy, className = '', children, disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & Look & { busy?: boolean }) {
  return (
    <button type="button" className={`${base} ${variants[variant]} ${sizes[size]} ${className}`} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : Icon && <Icon className="size-4" aria-hidden />}
      {children}
    </button>
  );
}

export function ButtonLink({ variant = 'secondary', size = 'md', icon: Icon, className = '', children, ...rest }: LinkProps & Look) {
  return (
    <Link className={`${base} ${variants[variant]} ${sizes[size]} ${className}`} {...rest}>
      {Icon && <Icon className="size-4" aria-hidden />}
      {children}
    </Link>
  );
}

export function IconButton({ icon: Icon, label, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={`inline-flex size-9 shrink-0 items-center justify-center rounded-control text-muted transition-colors duration-150 hover:bg-raised hover:text-text disabled:opacity-50 ${className}`} {...rest}>
      <Icon className="size-[18px]" aria-hidden />
    </button>
  );
}
