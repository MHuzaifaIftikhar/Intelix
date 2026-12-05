import type { ReactNode } from 'react';
import { FilePenLine, MessageSquare, PenLine, Plus, ScanSearch, SendHorizontal, ShieldBan } from 'lucide-react';
import { useStore } from '../store';
import type { Lead } from '../types';
import { cx, fmtTime } from './ui';

function StatusPill({ on, label }: { on: boolean; label?: string }) {
  return (
    <span className={cx('rounded-full px-2 py-0.5 text-[10px] font-bold', on ? 'bg-aqua/25 text-aqua-deep' : 'bg-sky text-ink-muted')}>
      {label ?? (on ? 'Active' : 'Standby')}
    </span>
  );
}

type IconTone = 'brand' | 'teal' | 'rose' | 'violet';
const ICON_TONES: Record<IconTone, string> = {
  brand: 'from-[#3b82f6] to-[#1d4ed8] shadow-[0_6px_14px_-6px_rgba(37,99,235,.7)]',
  teal: 'from-[#14b8a6] to-[#0f766e] shadow-[0_6px_14px_-6px_rgba(13,148,136,.7)]',
  rose: 'from-[#fb7185] to-[#e11d48] shadow-[0_6px_14px_-6px_rgba(225,29,72,.6)]',
  violet: 'from-[#a78bfa] to-[#6d28d9] shadow-[0_6px_14px_-6px_rgba(109,40,217,.6)]',
};

function AgentCard({ icon, iconTone = 'brand', title, desc, metric, metricTone, on, statusLabel }: {
  icon: ReactNode; iconTone?: IconTone; title: string; desc: string; metric: ReactNode; metricTone?: string; on: boolean; statusLabel?: string;
}) {
  return (
    <div className="rounded-2xl border border-line/80 bg-white p-4 transition hover:border-brand/30 hover:shadow-[0_12px_28px_-20px_rgba(16,44,70,.5)]">
      <div className="mb-3 flex items-center justify-between">
        <span className={cx('flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br text-white', ICON_TONES[iconTone])}>{icon}</span>
        <StatusPill on={on} label={statusLabel} />
      </div>
      <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-muted">{desc}</p>
      <div className={cx('mt-2.5 text-[11px] font-semibold', metricTone ?? 'text-ink-muted')}>{metric}</div>
    </div>
  );
}

export function QuickLaunchAgents({ onConfigure }: { onConfigure: () => void }) {
  const { config, summary, leads } = useStore();
  const auto = !!config?.auto_send_enabled;
  const drafted = leads.filter((l) => l.draft || l.subject).length;
  return (
    <section className="glass-card flex flex-col rounded-3xl p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-ink">Core Engines</h2>
          <p className="text-xs text-ink-muted">Automated qualification, verification, and outbound delivery</p>
        </div>
        <button onClick={onConfigure} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 py-1.5 text-[11px] font-semibold text-ink hover:border-brand/40">
          <Plus className="h-3.5 w-3.5" /> Automation Rules
        </button>
      </div>
      <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
        <AgentCard
          icon={<SendHorizontal className="h-5 w-5" strokeWidth={2} />}
          iconTone="brand"
          title="Auto-Outreach"
          desc={`Sends a tailored reply automatically whenever a verified lead scores ${config?.min_score_threshold ?? 7}/10 or higher.`}
          metric={<>{summary?.auto_sent ?? 0} sent automatically · {auto ? (config?.dry_run ? 'Sandbox' : 'Live SMTP') : 'Standby'}</>}
          metricTone={auto ? 'text-aqua-deep' : undefined}
          on={auto}
        />
        <AgentCard
          icon={<ScanSearch className="h-5 w-5" strokeWidth={2} />}
          iconTone="teal"
          title="Contact Verifier"
          desc="Validates masked emails and phone numbers character-for-character—holding back uncertain matches."
          metric={<>{summary?.verified_emails ?? 0} confirmed · {summary?.holdouts ?? 0} held for review</>}
          metricTone="text-brand"
          on
        />
        <AgentCard
          icon={<ShieldBan className="h-5 w-5" strokeWidth={2} />}
          iconTone="rose"
          title="Noise & Spam Filter"
          desc="Drops bot submissions and low-effort inquiries immediately before wasting search or AI budget."
          metric={<>{summary?.spam_blocked ?? 0} filtered out</>}
          on
        />
        <AgentCard
          icon={<FilePenLine className="h-5 w-5" strokeWidth={2} />}
          iconTone="violet"
          title="Consultative Copywriter"
          desc="Drafts concise, natural outreach referencing each prospect's exact project scope and timeline."
          metric={<>{drafted} pitch{drafted === 1 ? '' : 'es'} drafted</>}
          metricTone="text-violet-700"
          on
        />
      </div>
    </section>
  );
}

const ACTIVITY_TINTS = ['bg-sky', 'bg-[#CFF7F3]', 'bg-[#DCEBFD]'];

function ActivityCard({ lead, tint }: { lead: Lead; tint: string }) {
  const { openPitch } = useStore();
  const sent = lead.email_status === 'Sent';
  return (
    <div className={cx('rounded-2xl p-4', tint)}>
      <div className="flex items-center justify-between text-[11px] text-ink-muted">
        <span>{new Date(lead.sent_at ?? lead.processed_at).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} · {fmtTime(lead.sent_at ?? lead.processed_at)}</span>
        <MessageSquare className="h-4 w-4" />
      </div>
      <h3 className="mt-1 text-base font-semibold leading-snug text-ink">
        {sent ? `Outreach sent to ${lead.first_name}` : lead.category === 'holdout' ? `${lead.first_name} held for review` : `Qualified ${lead.first_name}`}
      </h3>
      <p className="mt-1 line-clamp-2 text-xs text-ink-muted">
        {sent && lead.subject ? `“${lead.subject}” via ${lead.sender_name}` : lead.score_reasoning}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-brand px-2.5 py-1 text-[10px] font-semibold text-white">{lead.scoring_model}</span>
        <span className="rounded-full bg-white/80 px-2.5 py-1 text-[10px] font-semibold text-ink">Intent {lead.lead_score}/10</span>
        {lead.sendable && (
          <button onClick={() => openPitch(lead.lead_id)} className="ml-auto inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[10px] font-semibold text-brand hover:bg-white/70">
            <PenLine className="h-3 w-3" /> {sent ? 'View email' : 'Compose email'}
          </button>
        )}
      </div>
    </div>
  );
}

export function RecentActivity() {
  const { leads } = useStore();
  // Qualified prospects only (spam stays in the Leads filter): sent touches first (newest),
  // then highest intent, then newest processed.
  const recent = leads
    .filter((l) => l.category !== 'spam')
    .sort((a, b) =>
      Number(!!b.sent_at) - Number(!!a.sent_at)
      || (b.sent_at ?? '').localeCompare(a.sent_at ?? '')
      || b.lead_score - a.lead_score
      || b.processed_at.localeCompare(a.processed_at))
    .slice(0, 6);
  return (
    <section className="glass-card flex flex-col rounded-3xl p-5">
      <div className="mb-4">
        <h2 className="text-lg font-semibold tracking-tight text-ink">Recent Signals</h2>
        <p className="text-xs text-ink-muted">Latest verified prospects and outbound touches</p>
      </div>
      <div className="max-h-[392px] flex-1 space-y-3 overflow-y-auto pr-1">
        {recent.length === 0 && (
          <div className="flex h-40 items-center justify-center rounded-2xl border border-dashed border-line px-4 text-center text-xs text-ink-muted">
            Run the sample leads above or verify a custom inquiry to see live activity here.
          </div>
        )}
        {recent.map((l, i) => <ActivityCard key={l.lead_id} lead={l} tint={ACTIVITY_TINTS[i % ACTIVITY_TINTS.length]} />)}
      </div>
    </section>
  );
}
