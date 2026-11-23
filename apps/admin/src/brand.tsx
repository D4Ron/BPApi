/** OSEOR group logo + product name (the admin is themed on https://oseor.tg). */
import { cx } from './ui.tsx';

export function Brand({ light = true }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <img
        src={`${import.meta.env.BASE_URL}oseor-logo.png`}
        alt="OSEOR"
        className={cx(
          'size-10 rounded-xl bg-white object-contain p-1 shadow-sm',
          light ? 'ring-1 ring-white/20' : 'ring-1 ring-slate-200',
        )}
      />
      <div className="leading-tight">
        <p className={cx('font-display text-[15px] font-bold tracking-tight', light ? 'text-white' : 'text-navy-800')}>
          Bon Plan
        </p>
        <p className={cx('text-xs', light ? 'text-white/60' : 'text-slate-500')}>Groupe OSEOR</p>
      </div>
    </div>
  );
}
