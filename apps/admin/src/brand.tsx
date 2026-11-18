/** KBS mark + product name. */
import { cx } from './ui.tsx';

export function Brand({ light = true }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <img
        src={`${import.meta.env.BASE_URL}kbs-logo.png`}
        alt=""
        className="size-10 rounded-xl bg-white object-contain p-1 shadow-sm ring-1 ring-white/20"
      />
      <div className="leading-tight">
        <p className={cx('text-[15px] font-bold tracking-tight', light ? 'text-white' : 'text-navy-800')}>Bon Plan</p>
        <p className={cx('text-xs', light ? 'text-white/60' : 'text-slate-500')}>Kapi Consult · KBS</p>
      </div>
    </div>
  );
}
