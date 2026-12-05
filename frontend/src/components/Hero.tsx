import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Brain, ChevronDown, Cpu, Gauge, Loader2, Lock, Mail, PlayCircle, Radio, ScanSearch, SendHorizontal, ShieldAlert, ShieldCheck, Sparkles,
} from 'lucide-react';
import { useStore } from '../store';
import { cx } from './ui';

function Orb({ className, children, tone = 'light' }: { className: string; children: ReactNode; tone?: 'light' | 'aqua' | 'brand' }) {
  return (
    <div
      className={cx(
        'absolute flex items-center justify-center rounded-full border shadow-[0_18px_40px_-16px_rgba(0,0,0,.6)]',
        tone === 'light' && 'border-white/20 bg-white text-ink',
        tone === 'aqua' && 'border-aqua/40 bg-aqua text-ink',
        tone === 'brand' && 'border-white/15 bg-[#2563eb] text-white',
        className,
      )}
    >
      {children}
    </div>
  );
}

function StatusRow({ ok = true, icon, label, value }: { ok?: boolean; icon: ReactNode; label: string; value: string }) {
  return (
    <li className="flex items-center gap-2.5 px-3 py-2">
      <span className={cx('flex h-6 w-6 items-center justify-center rounded-md', ok ? 'bg-sky text-brand' : 'bg-rose-50 text-rose-600')}>{icon}</span>
      <span className="text-xs text-ink-muted">{label}</span>
      <span className={cx('ml-auto text-xs font-semibold', ok ? 'text-ink' : 'text-rose-600')}>{value}</span>
    </li>
  );
}

function SystemStatus() {
  const { health } = useStore();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const locked = health?.status === 'locked';
  const quotaOk = (health?.judge_quota_remaining ?? 1) > 0;
  const healthy = !!health && !locked && quotaOk;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const label = !health ? 'Connecting…' : locked ? 'Security lock engaged' : !quotaOk ? 'Quota exhausted' : 'All systems operational';

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        className={cx(
          'inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-semibold backdrop-blur transition',
          healthy ? 'border-white/15 bg-white/10 text-white hover:bg-white/15' : 'border-rose-300/50 bg-rose-500/25 text-rose-50 hover:bg-rose-500/35',
        )}
      >
        <span className={cx('h-2 w-2 rounded-full', !health ? 'bg-white/50' : healthy ? 'animate-pulse bg-aqua' : 'bg-rose-400')} />
        {label}
        <ChevronDown className={cx('h-3.5 w-3.5 opacity-70 transition', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="fade-up absolute left-0 top-full z-30 mt-2 w-72 overflow-hidden rounded-2xl border border-line bg-white text-ink shadow-[0_20px_45px_-20px_rgba(16,44,70,.55)]">
          <div className="border-b border-line/60 px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">System status</div>
          <ul className="divide-y divide-line/40">
            <StatusRow
              icon={<Radio className="h-3.5 w-3.5" />}
              label="Data source"
              value={health ? (health.mode === 'demo' ? 'Replay vault' : 'Live upstream') : '…'}
            />
            <StatusRow
              ok={!locked}
              icon={locked ? <ShieldAlert className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
              label="Code seal"
              value={locked ? 'Locked' : health?.integrity_seal_active ? 'Verified' : 'Dev'}
            />
            <StatusRow
              ok={!!health?.anti_debug_lock_active}
              icon={<Lock className="h-3.5 w-3.5" />}
              label="Tamper guard"
              value={health?.anti_debug_lock_active ? 'Armed' : 'Off'}
            />
            <StatusRow
              ok={quotaOk}
              icon={<Gauge className="h-3.5 w-3.5" />}
              label="Request quota"
              value={health ? `${health.judge_quota_remaining}/${health.judge_quota_max}` : '…'}
            />
            <StatusRow icon={<Cpu className="h-3.5 w-3.5" />} label="Intent scorer" value={health?.ai_provider ?? '…'} />
          </ul>
        </div>
      )}
    </div>
  );
}

export function Hero() {
  const { health, samples, runBatch, batchRunning } = useStore();
  const locked = health?.status === 'locked';

  return (
    <section className="hero-grid relative overflow-visible rounded-3xl px-7 py-8 text-white">
      {/* Floating pipeline orbs — clipped to the hero's rounded frame */}
      <div className="pointer-events-none absolute inset-0 hidden overflow-hidden rounded-3xl md:block" aria-hidden>
        <div className="absolute inset-y-0 right-0 w-[44%]">
          <Orb className="float-1 right-[36%] top-[12%] h-14 w-14" tone="brand"><ShieldCheck className="h-6 w-6" /></Orb>
          <Orb className="float-2 right-[8%] top-[10%] h-14 w-14"><ScanSearch className="h-6 w-6 text-[#0f766e]" /></Orb>
          <Orb className="float-3 right-[58%] top-[42%] h-16 w-16"><Brain className="h-7 w-7 text-[#2563eb]" /></Orb>
          <Orb className="float-1 right-[26%] top-[40%] h-20 w-20" tone="aqua"><Mail className="h-9 w-9" /></Orb>
          <Orb className="float-2 right-[4%] top-[54%] h-16 w-16"><SendHorizontal className="h-7 w-7 text-[#2563eb]" /></Orb>
          <Orb className="float-3 right-[46%] top-[74%] h-12 w-12" tone="brand"><Sparkles className="h-5 w-5" /></Orb>
        </div>
      </div>

      <div className="relative max-w-xl">
        <h1 className="text-2xl font-bold leading-snug tracking-tight md:text-[28px]">
          Turn masked inbound inquiries into verified sales conversations.
        </h1>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            onClick={() => void runBatch(samples)}
            disabled={batchRunning || !samples.length || locked}
            className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-blue-900/40 transition hover:bg-[#1d4ed8] disabled:opacity-50"
          >
            {batchRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlayCircle className="h-4 w-4" />}
            Verify All {samples.length || ''} Sample Leads
          </button>
          <SystemStatus />
        </div>
      </div>
    </section>
  );
}
