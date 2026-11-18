/** UI kit for the admin, in the Kapi Consult / KBS look (Tailwind v4 + lucide icons). */
import { Check, CircleAlert, Copy, Inbox, type LucideIcon } from 'lucide-react';
import {
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useEffect,
  useRef,
  useState,
} from 'react';
import { ApiError } from './api.ts';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Button({
  variant = 'primary',
  icon: Icon,
  className,
  children,
  ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  icon?: LucideIcon;
}) {
  return (
    <button
      type="button"
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold whitespace-nowrap transition-all duration-200 focus-visible:ring-4 focus-visible:outline-none active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50',
        variant === 'primary' &&
          'bg-brand-600 text-white shadow-sm shadow-brand-600/20 hover:-translate-y-px hover:bg-brand-700 hover:shadow-lift focus-visible:ring-brand-200',
        variant === 'secondary' &&
          'border border-slate-200 bg-white text-slate-700 shadow-card hover:-translate-y-px hover:border-slate-300 hover:bg-slate-50 focus-visible:ring-slate-200',
        variant === 'danger' && 'bg-white text-red-600 ring-1 ring-red-200 hover:bg-red-50 focus-visible:ring-red-200',
        variant === 'ghost' && 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-slate-200',
        className,
      )}
    >
      {Icon && <Icon className="size-4" aria-hidden />}
      {children}
    </button>
  );
}

const fieldCls =
  'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-card transition placeholder:text-slate-400 hover:border-slate-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-100 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500';

export function Input({ className, icon: Icon, ...p }: InputHTMLAttributes<HTMLInputElement> & { icon?: LucideIcon }) {
  if (!Icon) return <input {...p} className={cx(fieldCls, className)} />;
  return (
    <div className="relative">
      <Icon
        className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-400"
        aria-hidden
      />
      <input {...p} className={cx(fieldCls, 'pl-10', className)} />
    </div>
  );
}
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...p} className={cx(fieldCls, 'min-h-28 font-mono leading-relaxed', className)} />
);
export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...p} className={cx(fieldCls, 'cursor-pointer pr-9', className)} />
);

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is passed as children
    <label className="block space-y-1.5">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function Checkbox({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label
      className={cx(
        'inline-flex items-center gap-2 text-sm text-slate-700',
        disabled ? 'opacity-60' : 'cursor-pointer',
      )}
    >
      <input
        type="checkbox"
        className="size-4 rounded border-slate-300 accent-brand-600 transition"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

export function Toggle({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors duration-300 focus-visible:ring-4 focus-visible:ring-brand-100 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40',
        checked ? 'bg-brand-600' : 'bg-slate-300',
      )}
    >
      <span
        className={cx(
          'absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-md transition-transform duration-300 ease-[cubic-bezier(.22,1,.36,1)]',
          checked && 'translate-x-5',
        )}
      />
    </button>
  );
}

export function Card({
  title,
  subtitle,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      className={cx(
        'rounded-2xl border border-slate-200/80 bg-white shadow-card transition-shadow duration-300 hover:shadow-md',
        className,
      )}
    >
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 pb-1">
          <div>
            <h2 className="font-semibold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
          <div className="flex flex-wrap gap-2">{actions}</div>
        </header>
      )}
      <div className={cx('p-5', bodyClassName)}>{children}</div>
    </section>
  );
}

const badgeColors = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200/70',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200/70',
  slate: 'bg-slate-100 text-slate-700 ring-slate-200/70',
  red: 'bg-red-50 text-red-700 ring-red-200/70',
  brand: 'bg-brand-50 text-brand-700 ring-brand-200/70',
  yellow: 'bg-accent-300/40 text-navy-800 ring-accent-400/60',
};
const dotColors = {
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  slate: 'bg-slate-400',
  red: 'bg-red-500',
  brand: 'bg-brand-500',
  yellow: 'bg-accent-500',
};
export const Badge = ({
  color = 'slate',
  dot,
  children,
}: {
  color?: keyof typeof badgeColors;
  dot?: boolean;
  children: ReactNode;
}) => (
  <span
    className={cx(
      'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset',
      badgeColors[color],
    )}
  >
    {dot && <span className={cx('size-1.5 rounded-full', dotColors[color])} />}
    {children}
  </span>
);

export function PageTitle({
  children,
  subtitle,
  actions,
}: {
  children: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4 animate-fade-up">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[1.75rem]">{children}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const e = error instanceof ApiError ? error : null;
  return (
    <div
      role="alert"
      className="flex gap-3 rounded-xl border border-red-200 bg-red-50/80 p-3.5 text-sm text-red-800 animate-scale-in"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>
        <p className="font-medium">{error instanceof Error ? error.message : 'Erreur inattendue.'}</p>
        {e?.errors.length ? (
          <ul className="mt-1 list-disc pl-5">
            {e.errors.map((x) => (
              <li key={x.path + x.message}>
                <code>{x.path}</code> : {x.message}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

export function Secret({ value, note }: { value: string; note: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2 rounded-xl border border-accent-400 bg-accent-300/25 p-3.5 text-sm animate-scale-in">
      <p className="font-medium text-navy-800">{note}</p>
      <div className="flex gap-2">
        <code className="flex-1 rounded-lg bg-white px-2.5 py-1.5 break-all ring-1 ring-accent-400/60">{value}</code>
        <Button
          variant="secondary"
          icon={copied ? Check : Copy}
          onClick={() => {
            void navigator.clipboard.writeText(value);
            setCopied(true);
          }}
        >
          {copied ? 'Copié' : 'Copier'}
        </Button>
      </div>
    </div>
  );
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="-mx-5 overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-y border-slate-100 bg-slate-50/70">
            {head.map((h, i) => (
              <th
                key={h || `col-${i}`}
                className="px-5 py-2.5 text-left text-xs font-semibold tracking-wide whitespace-nowrap text-slate-500 uppercase"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="stagger divide-y divide-slate-100 [&>tr]:transition-colors [&>tr:hover]:bg-brand-50/40">
          {children}
        </tbody>
      </table>
    </div>
  );
}

export const Td = ({ children, className }: { children: ReactNode; className?: string }) => (
  <td className={cx('px-5 py-3 align-middle', className)}>{children}</td>
);

export const Skeleton = ({ className }: { className?: string }) => (
  <div className={cx('skeleton rounded-lg', className)} />
);

export const Loading = () => (
  <div className="space-y-3" role="status" aria-busy="true" aria-label="Chargement">
    <Skeleton className="h-4 w-1/3" />
    <Skeleton className="h-10 w-full" />
    <Skeleton className="h-10 w-full" />
    <Skeleton className="h-10 w-5/6" />
  </div>
);

const chipColors = {
  brand: 'bg-brand-50 text-brand-600 ring-brand-100',
  green: 'bg-emerald-50 text-emerald-600 ring-emerald-100',
  amber: 'bg-amber-50 text-amber-600 ring-amber-100',
  navy: 'bg-navy-800 text-accent-400 ring-navy-700',
  slate: 'bg-slate-100 text-slate-500 ring-slate-200',
  red: 'bg-red-50 text-red-600 ring-red-100',
};
export const IconChip = ({ icon: Icon, color = 'brand' }: { icon: LucideIcon; color?: keyof typeof chipColors }) => (
  <span className={cx('inline-flex size-9 shrink-0 items-center justify-center rounded-xl ring-1', chipColors[color])}>
    <Icon className="size-[18px]" aria-hidden />
  </span>
);

/** Counts up to `value` once, on mount (instant when the user prefers reduced motion). */
export function useCountUp(value: number | undefined, ms = 700) {
  const [shown, setShown] = useState(0);
  const raf = useRef(0);
  useEffect(() => {
    if (value === undefined) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(value);
      return;
    }
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      setShown(Math.round(value * (1 - (1 - p) ** 3)));
      if (p < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [value, ms]);
  return value === undefined ? undefined : shown;
}

export function StatCard({
  icon,
  color = 'brand',
  label,
  value,
  unit,
  footer,
}: {
  icon: LucideIcon;
  color?: keyof typeof chipColors;
  label: string;
  value: number | undefined;
  unit?: string;
  footer?: ReactNode;
}) {
  const n = useCountUp(value);
  return (
    <div className="group rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lift">
      <div className="flex items-center gap-3">
        <IconChip icon={icon} color={color} />
        <p className="text-sm font-medium text-slate-500">{label}</p>
      </div>
      <p className="mt-4 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
        {n === undefined ? <Skeleton className="h-8 w-16" /> : n.toLocaleString('fr-FR')}
        {unit && n !== undefined && <span className="ml-1 text-base font-semibold text-slate-400">{unit}</span>}
      </p>
      {footer && <div className="mt-2 text-sm text-slate-500">{footer}</div>}
    </div>
  );
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  children,
}: {
  icon?: LucideIcon;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center animate-fade-in">
      <span className="mb-3 inline-flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-500 ring-1 ring-brand-100">
        <Icon className="size-6" aria-hidden />
      </span>
      <p className="font-semibold text-slate-800">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-slate-500">{children}</div>}
    </div>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials =
    name
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase())
      .join('') || '?';
  return (
    <span
      className={cx(
        'inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-navy-800 to-brand-600 text-xs font-bold text-white ring-2 ring-white',
        className,
      )}
    >
      {initials}
    </span>
  );
}

/** Primary link styled as a button (for navigation to "new" pages). */
export const linkButton =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-brand-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm shadow-brand-600/20 transition-all duration-200 hover:-translate-y-px hover:bg-brand-700 hover:shadow-lift';
