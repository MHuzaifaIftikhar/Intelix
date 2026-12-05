import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Bell, Bot, History, LayoutGrid, ListChecks, MessageSquareText, Search, Settings2, Users, BarChart3, Wand2,
} from 'lucide-react';
import { useStore } from '../store';
import { cx } from './ui';

export type TabKey = 'command' | 'leads' | 'senders';

export function IntelixWordmark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  return (
    <div className="select-none leading-none">
      <div
        className={cx(
          'font-extrabold tracking-[-0.03em]',
          size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-base' : 'text-[21px]',
        )}
      >
        <span className="text-[#0f172a]">intel</span>
        <span className="text-[#2563eb]">ix.</span>
      </div>
      <div
        className={cx(
          'font-medium tracking-[-0.01em] text-[#2563eb]/85',
          size === 'lg' ? 'mt-1 text-xs' : 'mt-0.5 text-[10px]',
        )}
      >
        From signals to opportunities.
      </div>
    </div>
  );
}

function NavIcon({ active, label, onClick, children }: { active?: boolean; label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className={cx(
        'group relative flex h-10 w-10 items-center justify-center rounded-xl transition',
        active ? 'bg-sky text-brand shadow-[inset_0_0_0_1px_rgba(37,99,235,.22)]' : 'text-ink-muted hover:bg-sky/60 hover:text-ink',
      )}
    >
      {children}
      <span className="pointer-events-none absolute left-12 z-50 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow transition group-hover:opacity-100">
        {label}
      </span>
    </button>
  );
}

export function Sidebar({
  tab, onTab, onSettings, onScrollTo, panelOpen, onTogglePanel,
}: {
  tab: TabKey;
  onTab: (t: TabKey) => void;
  onSettings: () => void;
  onScrollTo: (id: string) => void;
  panelOpen: boolean;
  onTogglePanel: () => void;
}) {
  const { config } = useStore();
  return (
    <aside className="flex w-[68px] shrink-0 flex-col items-center border-r border-line/70 bg-white py-4">
      <button
        type="button"
        onClick={() => onTab('command')}
        title="intelix. — From signals to opportunities."
        className="mb-6 flex h-10 w-10 items-center justify-center rounded-xl bg-[#0f172a] shadow-[0_8px_20px_-8px_rgba(15,23,42,.65)] transition hover:scale-[1.03]"
      >
        <span className="text-[15px] font-extrabold tracking-tight text-white">
          i<span className="text-[#3b82f6]">x.</span>
        </span>
      </button>
      <nav className="flex flex-col items-center gap-2">
        <NavIcon active={tab === 'command'} label="Overview" onClick={() => onTab('command')}><LayoutGrid className="h-[18px] w-[18px]" /></NavIcon>
        <NavIcon label="Verification Studio" onClick={() => { onTab('command'); onScrollTo('unmasker'); }}><Wand2 className="h-[18px] w-[18px]" /></NavIcon>
        <NavIcon active={tab === 'leads'} label="Leads Pipeline" onClick={() => onTab('leads')}><ListChecks className="h-[18px] w-[18px]" /></NavIcon>
        <NavIcon active={tab === 'senders'} label="Mailboxes & Sent Log" onClick={() => onTab('senders')}><Users className="h-[18px] w-[18px]" /></NavIcon>
        <NavIcon label="Analytics" onClick={() => { onTab('command'); onScrollTo('analytics'); }}><BarChart3 className="h-[18px] w-[18px]" /></NavIcon>
      </nav>
      <div className="mt-auto flex flex-col items-center gap-2">
        <NavIcon active={panelOpen} label="Activity Feed" onClick={onTogglePanel}><MessageSquareText className="h-[18px] w-[18px]" /></NavIcon>
        <NavIcon label="Automation Settings" onClick={onSettings}><Settings2 className="h-[18px] w-[18px]" /></NavIcon>
        <div
          className={cx('mt-2 h-2 w-2 rounded-full', config?.auto_send_enabled ? 'animate-pulse bg-aqua' : 'bg-line')}
          title={config?.auto_send_enabled ? 'Auto-Outreach active' : 'Auto-Outreach paused'}
        />
      </div>
    </aside>
  );
}

export function TopBar({
  search, onSearch, onSubmitSearch, onHistory, onTogglePanel, panelOpen,
}: {
  search: string;
  onSearch: (q: string) => void;
  onSubmitSearch: () => void;
  onHistory: () => void;
  onTogglePanel: () => void;
  panelOpen: boolean;
}) {
  const { config, setConfig, health, summary } = useStore();
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const autoOn = !!config?.auto_send_enabled;
  const locked = health?.status === 'locked';

  // Bell badge = sends since the activity feed was last opened (persisted across reloads).
  const sentTotal = summary?.emails_sent ?? 0;
  const [seenSent, setSeenSent] = useState(() => Number(localStorage.getItem('intelix.seenSent') ?? 0) || 0);
  useEffect(() => {
    if (!summary) return;
    // Mark everything seen while the feed is open; re-baseline if the session was reset.
    if (panelOpen || sentTotal < seenSent) {
      setSeenSent(sentTotal);
      localStorage.setItem('intelix.seenSent', String(sentTotal));
    }
  }, [panelOpen, sentTotal, seenSent, summary]);
  const unseen = Math.max(0, sentTotal - seenSent);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggle = async () => {
    setBusy(true);
    await setConfig({ auto_send_enabled: !autoOn });
    setBusy(false);
  };

  return (
    <header className="flex h-16 shrink-0 items-center gap-4 border-b border-line/70 bg-white/95 px-5 backdrop-blur">
      <div className="hidden md:block">
        <IntelixWordmark />
      </div>
      <form
        className="relative ml-2 w-full max-w-md"
        onSubmit={(e) => { e.preventDefault(); onSubmitSearch(); }}
      >
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
        <input
          ref={inputRef}
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder="Search prospects, verified emails, or cities…"
          className="glass-input h-10 w-full rounded-xl pl-9 pr-16 text-xs text-ink placeholder:text-ink-muted/70"
        />
        <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-line bg-canvas px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted">
          Ctrl K
        </kbd>
      </form>

      <div className="ml-auto flex items-center gap-1.5">
        <button
          onClick={toggle}
          disabled={busy || !config || locked}
          title="Automatically draft and send personalized emails to high-intent verified leads"
          className={cx(
            'flex h-10 items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition disabled:opacity-50',
            autoOn
              ? 'border-transparent bg-gradient-to-r from-[#2563eb] to-aqua-deep text-white shadow-[0_8px_22px_-10px_rgba(37,99,235,.8)]'
              : 'border-line bg-white text-ink hover:border-brand/40',
          )}
        >
          <Bot className={cx('h-4 w-4', autoOn && 'animate-pulse')} />
          <span className="hidden sm:inline">Auto-Outreach {autoOn ? 'ON' : 'OFF'}</span>
          <span className={cx('hidden text-[10px] font-medium lg:inline', autoOn ? 'text-white/85' : 'text-ink-muted')}>
            Score ≥ {config?.min_score_threshold ?? 7} · {config?.dry_run === false ? 'Live SMTP' : 'Sandbox'}
          </span>
          <span className={cx('relative inline-flex h-4.5 w-8 items-center rounded-full transition', autoOn ? 'bg-white/35' : 'bg-line')}>
            <span className={cx('inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition', autoOn ? 'translate-x-4' : 'translate-x-0.5')} />
          </span>
        </button>
        <button onClick={onHistory} title="Sent outreach log" className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-sky hover:text-ink">
          <History className="h-[18px] w-[18px]" />
        </button>
        <button
          onClick={onTogglePanel}
          title={unseen ? `${unseen} new outreach event${unseen === 1 ? '' : 's'}` : 'Live activity feed'}
          aria-label={unseen ? `Activity feed, ${unseen} new` : 'Activity feed'}
          className={cx('relative flex h-10 w-10 items-center justify-center rounded-xl hover:bg-sky hover:text-ink', panelOpen ? 'text-brand' : 'text-ink-muted')}
        >
          <Bell className="h-[18px] w-[18px]" />
          {unseen > 0 && (
            <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-aqua px-1 text-[9px] font-bold text-ink">
              {unseen > 99 ? '99+' : unseen}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}
