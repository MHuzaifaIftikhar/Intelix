import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Pause, Play, Search, Terminal, Trash2, X } from 'lucide-react';
import { useStore } from '../store';
import type { LogEntry } from '../types';
import { cx, fmtTime } from './ui';

const SOURCES = ['All events', 'Gateway', 'Spam Gate', 'Mask Regex', 'AI Score', 'AI Pitch', 'Autopilot', 'Dispatch'] as const;
type Source = (typeof SOURCES)[number];

const LEVEL_DOT: Record<LogEntry['level'], string> = {
  info: 'bg-brand',
  success: 'bg-aqua',
  warn: 'bg-amber-500',
  error: 'bg-rose-500',
};

const isOutbound = (l: LogEntry) => l.source.includes('Dispatch') && l.level === 'success';

export function EventPanel({ onClose }: { onClose: () => void }) {
  const { logs, streamStatus, clearLogs } = useStore();
  const [src, setSrc] = useState<Source>('All events');
  const [q, setQ] = useState('');
  const [paused, setPaused] = useState(false);
  const [frozen, setFrozen] = useState<LogEntry[] | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const visible = useMemo(() => {
    let base = paused && frozen ? frozen : logs;
    if (src === 'Dispatch') base = base.filter((l) => l.source.includes('Dispatch') || l.source.includes('Idempotency'));
    else if (src !== 'All events') base = base.filter((l) => l.source === src);
    const needle = q.trim().toLowerCase();
    return needle ? base.filter((l) => `${l.source} ${l.message}`.toLowerCase().includes(needle)) : base;
  }, [logs, frozen, paused, src, q]);

  useEffect(() => {
    if (!paused && bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [visible, paused]);

  const togglePause = () => {
    setFrozen(paused ? null : logs);
    setPaused(!paused);
  };

  return (
    <aside className="drawer-in flex h-full w-[340px] shrink-0 flex-col border-l border-line/70 bg-white">
      <div className="flex items-center gap-2 border-b border-line/70 px-4 py-3">
        <div className="relative">
          <select
            value={src}
            onChange={(e) => setSrc(e.target.value as Source)}
            className="glass-input h-9 appearance-none rounded-xl pl-8 pr-8 text-xs font-semibold text-ink"
            aria-label="Filter event source"
          >
            {SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <Terminal className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-brand" />
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
        </div>
        <span
          className={cx(
            'flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold',
            streamStatus === 'live' ? 'bg-aqua/20 text-aqua-deep' : streamStatus === 'polling' ? 'bg-sky text-brand' : 'bg-amber-50 text-amber-700',
          )}
        >
          <span className={cx('h-1.5 w-1.5 rounded-full', streamStatus === 'live' ? 'animate-pulse bg-aqua' : streamStatus === 'polling' ? 'bg-brand' : 'bg-amber-500')} />
          {streamStatus === 'live' ? 'LIVE' : streamStatus === 'polling' ? 'POLLING' : '…'}
        </span>
        <div className="ml-auto flex items-center">
          <button onClick={togglePause} className="rounded-lg p-1.5 text-ink-muted hover:bg-sky hover:text-ink" title={paused ? 'Resume' : 'Pause'}>
            {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
          <button onClick={clearLogs} className="rounded-lg p-1.5 text-ink-muted hover:bg-sky hover:text-ink" title="Clear">
            <Trash2 className="h-4 w-4" />
          </button>
          <button onClick={onClose} className="rounded-lg p-1.5 text-ink-muted hover:bg-sky hover:text-ink" title="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div ref={bodyRef} className="flex-1 space-y-2.5 overflow-y-auto bg-canvas/60 px-4 py-4">
        <div className="max-w-[88%] rounded-2xl rounded-tl-md bg-white p-3 text-xs leading-relaxed text-ink shadow-sm">
          <span className="font-bold text-[#0f172a]">intel<span className="text-[#2563eb]">ix.</span></span> live stream — verification checks, intent scores, and outbound emails appear here as they happen.
        </div>
        {visible.map((l) => {
          const out = isOutbound(l);
          return (
            <div key={l.id} className={cx('flex', out ? 'justify-end' : 'justify-start')}>
              <div
                className={cx(
                  'max-w-[88%] rounded-2xl px-3 py-2 text-xs leading-relaxed shadow-sm',
                  out ? 'rounded-tr-md bg-brand text-white' : 'rounded-tl-md bg-white text-ink',
                  l.level === 'warn' && !out && 'ring-1 ring-amber-200',
                  l.level === 'error' && 'ring-1 ring-rose-300',
                )}
              >
                <div className={cx('mb-0.5 flex items-center gap-1.5 text-[10px] font-semibold', out ? 'text-white/80' : 'text-ink-muted')}>
                  {!out && <span className={cx('h-1.5 w-1.5 rounded-full', LEVEL_DOT[l.level])} />}
                  {l.source}
                  <span className="font-normal">· {fmtTime(l.timestamp)}</span>
                </div>
                <div className="break-words">{l.message}</div>
              </div>
            </div>
          );
        })}
        {visible.length === 0 && logs.length > 0 && <div className="text-center text-[11px] text-ink-muted">No events match.</div>}
      </div>

      <div className="border-t border-line/70 p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter events…"
            className="glass-input h-10 w-full rounded-xl pl-8 pr-3 text-xs placeholder:text-ink-muted/70"
          />
        </div>
        <div className="mt-1.5 text-center text-[10px] text-ink-muted">{logs.length} events{paused ? ' · paused' : ''}</div>
      </div>
    </aside>
  );
}
