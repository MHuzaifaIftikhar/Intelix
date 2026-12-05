import type { ReactNode } from 'react';
import { CheckCircle2, Clock, Ban, HelpCircle, ShieldCheck, Send, AlertTriangle, MinusCircle } from 'lucide-react';
import type { EmailStatus, Lead, LeadCategory } from '../types';
import { useStore } from '../store';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export const btn = {
  primary:
    'inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-brand to-brand-dark px-3.5 py-2 text-xs font-semibold text-white shadow-[0_6px_18px_-6px_rgba(0,98,196,.55)] transition hover:brightness-110 active:scale-[.98] disabled:opacity-50 disabled:hover:brightness-100',
  secondary:
    'inline-flex items-center justify-center gap-1.5 rounded-xl border border-line/70 bg-white px-3.5 py-2 text-xs font-semibold text-brand-darker shadow-sm transition hover:bg-white active:scale-[.98] disabled:opacity-50',
  ghost:
    'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-muted transition hover:bg-white hover:text-ink disabled:opacity-50',
};

type Tone = 'brand' | 'green' | 'amber' | 'red' | 'slate' | 'violet';
const TONES: Record<Tone, string> = {
  brand: 'bg-sky text-brand-darker border-line',
  green: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  red: 'bg-rose-50 text-rose-700 border-rose-200',
  slate: 'bg-slate-50 text-slate-600 border-slate-200',
  violet: 'bg-violet-50 text-violet-700 border-violet-200',
};

export function Pill({ tone = 'brand', icon, children, className }: { tone?: Tone; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold', TONES[tone], className)}>
      {icon}
      {children}
    </span>
  );
}

export function EmailStatusPill({ lead }: { lead: Lead }) {
  const s: EmailStatus = lead.email_status;
  if (s === 'Sent')
    return <Pill tone="green" icon={<Send className="h-3 w-3" />}>{lead.auto_sent ? 'Auto-Sent' : 'Sent'}</Pill>;
  if (s === 'Waiting') return <Pill tone="amber" icon={<Clock className="h-3 w-3 animate-spin" />}>Waiting</Pill>;
  if (s === 'Failed') return <Pill tone="red" icon={<AlertTriangle className="h-3 w-3" />}>Failed</Pill>;
  if (!lead.sendable) return <Pill tone="slate" icon={<MinusCircle className="h-3 w-3" />}>Not Eligible</Pill>;
  return <Pill tone="brand" icon={<Clock className="h-3 w-3" />}>Not Sent</Pill>;
}

export function CategoryPill({ category }: { category: LeadCategory }) {
  switch (category) {
    case 'resolved':
      return <Pill tone="green" icon={<ShieldCheck className="h-3 w-3" />}>Resolved</Pill>;
    case 'holdout':
      return <Pill tone="amber" icon={<HelpCircle className="h-3 w-3" />}>Ambiguous Holdout</Pill>;
    case 'spam':
      return <Pill tone="red" icon={<Ban className="h-3 w-3" />}>Spam Blocked</Pill>;
    default:
      return <Pill tone="slate" icon={<CheckCircle2 className="h-3 w-3" />}>Unresolved</Pill>;
  }
}

export function scoreColor(score: number): string {
  if (score <= 1) return '#e11d48';
  if (score < 5) return '#d97706';
  if (score < 7) return '#00B3A8';
  return '#0078E8';
}

export function ScoreGauge({ score, size = 112 }: { score: number; size?: number }) {
  const stroke = 9;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(10, score)) / 10;
  const color = scoreColor(score);
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(217,240,250,1)" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ transition: 'stroke-dashoffset 1s cubic-bezier(.16,1,.3,1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-extrabold tracking-tight" style={{ color }}>{score}</span>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">/ 10 intent</span>
      </div>
    </div>
  );
}

export function ScoreBar({ score }: { score: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-14 overflow-hidden rounded-full bg-line/40">
        <div className="h-full rounded-full" style={{ width: `${score * 10}%`, background: scoreColor(score) }} />
      </div>
      <span className="text-xs font-bold tabular-nums" style={{ color: scoreColor(score) }}>{score}</span>
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('glass-card rounded-3xl', className)}>{children}</div>;
}

export function SectionTitle({ icon, title, subtitle, right }: { icon?: ReactNode; title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-2.5">
        {icon && <div className="mt-0.5 rounded-lg bg-sky p-1.5 text-brand-dark">{icon}</div>}
        <div>
          <h2 className="text-sm font-bold text-ink">{title}</h2>
          {subtitle && <p className="text-xs text-ink-muted">{subtitle}</p>}
        </div>
      </div>
      {right}
    </div>
  );
}

export function Toasts() {
  const { toasts } = useStore();
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[70] flex w-80 -translate-x-1/2 flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cx(
            'fade-up pointer-events-auto rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-lg backdrop-blur-xl',
            t.kind === 'success' && 'border-emerald-200 bg-emerald-50/95 text-emerald-900',
            t.kind === 'error' && 'border-rose-200 bg-rose-50/95 text-rose-900',
            t.kind === 'info' && 'border-line bg-white/95 text-brand-darker',
          )}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
