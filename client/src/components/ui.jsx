import { useEffect } from 'react';
import { AlertCircle, RefreshCw, X } from 'lucide-react';

export function Card({ className = '', hover = false, children, ...rest }) {
  return (
    <div className={`glass ${hover ? 'card-hover' : ''} ${className}`} {...rest}>
      {children}
    </div>
  );
}

const BTN_VARIANTS = {
  primary: 'btn',
  secondary: 'rounded-2xl border border-white/15 bg-white/10 hover:bg-white/16 text-white font-extrabold transition active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed',
  indigo: 'rounded-2xl border border-indigo-400/35 bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-100 font-extrabold transition active:scale-95 disabled:opacity-45',
  danger: 'rounded-2xl border border-rose-400/35 bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 font-extrabold transition active:scale-95 disabled:opacity-45',
  ghost: 'rounded-xl hover:bg-white/10 text-white/75 hover:text-white font-bold transition active:scale-95 disabled:opacity-45',
};

export function Button({ variant = 'primary', className = '', type = 'button', children, ...rest }) {
  return (
    <button type={type} className={`${BTN_VARIANTS[variant] || BTN_VARIANTS.primary} ${className}`} {...rest}>
      {children}
    </button>
  );
}

const BADGE_TONES = {
  amber: 'border-amber-300/35 bg-amber-500/18 text-amber-200',
  emerald: 'border-emerald-300/35 bg-emerald-500/18 text-emerald-200',
  indigo: 'border-indigo-300/35 bg-indigo-500/18 text-indigo-200',
  rose: 'border-rose-300/35 bg-rose-500/18 text-rose-200',
  neutral: 'border-white/15 bg-white/10 text-white/80',
};

export function Badge({ tone = 'neutral', className = '', children }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${BADGE_TONES[tone] || BADGE_TONES.neutral} ${className}`}>
      {children}
    </span>
  );
}

export function StatCard({ label, value, sub, tone = 'text-orange-300' }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-black/25 px-2.5 py-2.5 text-center">
      <p className={`text-lg font-extrabold tabular-nums leading-tight ${tone}`}>{value}</p>
      <p className="text-[11px] font-bold text-white/65 leading-tight mt-0.5">{label}</p>
      {sub && <p className="text-[10px] text-white/45 mt-0.5">{sub}</p>}
    </div>
  );
}

export function XPProgress({ level = 1, currentXp = 0, nextXp = 100, percent = 0 }) {
  const safePct = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] font-extrabold">
        <span className="text-amber-200">Level {level}</span>
        <span className="text-white/65 tabular-nums">{currentXp} / {nextXp} XP ({safePct}%)</span>
      </div>
      <div
        role="progressbar"
        aria-label={`Level ${level} XP progress`}
        aria-valuenow={safePct}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2.5 rounded-full bg-white/10 overflow-hidden border border-white/10"
      >
        <div
          className="h-full rounded-full bg-linear-to-r from-amber-400 via-orange-400 to-rose-400 transition-all duration-500 ease-out"
          style={{ width: `${safePct}%` }}
        />
      </div>
    </div>
  );
}

export function AchievementCard({ achievement }) {
  const a = achievement;
  return (
    <div
      className={`flex items-center gap-3 rounded-2xl border p-3 transition ${
        a.unlocked
          ? 'border-amber-300/40 bg-amber-500/15 shadow-[0_6px_18px_-8px_rgba(251,191,36,0.45)]'
          : 'border-white/10 bg-black/25 opacity-60'
      }`}
    >
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/10 text-2xl" aria-hidden="true">
        {a.icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="text-sm font-extrabold truncate">{a.title}</p>
          {a.unlocked && <Badge tone="amber" className="py-0 text-[10px]">Unlocked</Badge>}
        </div>
        <p className="text-[11px] text-white/65 leading-snug">{a.description}</p>
      </div>
      <span className="shrink-0 text-[11px] font-extrabold text-amber-200 tabular-nums">+{a.xpReward} XP</span>
    </div>
  );
}

export function LoadingState({ label = 'Loading…' }) {
  return (
    <div className="space-y-2.5 py-4" role="status" aria-live="polite">
      <div className="shimmer h-12 rounded-2xl" />
      <div className="shimmer h-12 rounded-2xl" />
      <p className="text-center text-xs font-bold text-white/60">{label}</p>
    </div>
  );
}

export function EmptyState({ icon = '✨', title, description, action }) {
  return (
    <div className="rounded-2xl border border-dashed border-white/15 bg-black/20 p-6 text-center space-y-1.5">
      <p className="text-2xl" aria-hidden="true">{icon}</p>
      <p className="text-sm font-extrabold text-white/85">{title}</p>
      {description && <p className="text-xs text-white/55 max-w-xs mx-auto">{description}</p>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <div role="alert" className="rounded-2xl border border-rose-400/35 bg-rose-500/15 p-4 flex items-center gap-3 text-sm text-rose-100">
      <AlertCircle className="h-5 w-5 shrink-0 text-rose-300" aria-hidden="true" />
      <p className="flex-1 font-bold">{message}</p>
      {onRetry && (
        <Button variant="secondary" className="px-3 py-1.5 text-xs inline-flex items-center gap-1" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Retry
        </Button>
      )}
    </div>
  );
}

export function Toast({ message, error, onDismiss }) {
  if (!message && !error) return null;
  const isErr = Boolean(error);
  return (
    <div
      role={isErr ? 'alert' : 'status'}
      className={`pop-in flex items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-sm font-bold ${
        isErr
          ? 'border-rose-400/40 bg-rose-500/20 text-rose-100'
          : 'border-emerald-400/40 bg-emerald-500/20 text-emerald-100'
      }`}
    >
      <span className="flex-1 text-center">{error || message}</span>
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="rounded-lg p-1 hover:bg-white/10" aria-label="Dismiss message">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function Modal({ open, title, onClose, children }) {
  useEffect(() => {
    if (!open) return;
    const onKey = e => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 backdrop-blur-sm p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="glass pop-in w-full max-w-md p-5 space-y-3"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-xl p-1.5 hover:bg-white/10 text-white/70" aria-label="Close dialog">
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
