import { Activity, BadgeCheck, Brain, MailCheck, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { useStore } from '../store';
import { cx } from './ui';

type Tint = 'sky' | 'aqua' | 'white' | 'azure' | 'navy';
const TINTS: Record<Tint, string> = {
  sky: 'bg-sky border-line',
  aqua: 'bg-[#CFF7F3] border-[#9BEAE3]',
  white: 'bg-white border-line',
  azure: 'bg-[#DCEBFD] border-[#B5D4F8]',
  navy: 'bg-ink border-ink text-white',
};

function Tile({ tint, icon, value, label, foot, onClick }: {
  tint: Tint; icon: ReactNode; value: ReactNode; label: string; foot: ReactNode; onClick?: () => void;
}) {
  const dark = tint === 'navy';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={cx(
        'group flex min-h-[152px] flex-col rounded-2xl border p-4 text-left transition disabled:cursor-default',
        TINTS[tint],
        onClick && 'hover:-translate-y-0.5 hover:shadow-[0_16px_34px_-20px_rgba(16,44,70,.45)]',
      )}
    >
      <span className={cx('mb-auto', dark ? 'text-aqua' : 'text-ink')}>{icon}</span>
      <span className={cx('mt-6 text-[34px] font-semibold leading-none tracking-tight tabular-nums', dark ? 'text-white' : 'text-ink')}>{value}</span>
      <span className={cx('mt-2 text-xs font-semibold', dark ? 'text-white' : 'text-ink')}>{label}</span>
      <span className={cx('mt-0.5 text-[11px]', dark ? 'text-white/65' : 'text-ink-muted')}>{foot}</span>
    </button>
  );
}

export function StatCards({ onNavigate }: { onNavigate: (filter: string) => void }) {
  const { summary: s } = useStore();
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold tracking-tight text-ink">Pipeline Overview</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Tile
          tint="sky"
          icon={<Activity className="h-6 w-6" />}
          value={s?.leads_processed ?? 0}
          label="Inquiries Screened"
          foot={<>{s?.spam_blocked ?? 0} spam filtered · {s?.holdouts ?? 0} held</>}
          onClick={() => onNavigate('all')}
        />
        <Tile
          tint="aqua"
          icon={<BadgeCheck className="h-6 w-6" />}
          value={s?.verified_contacts ?? 0}
          label="Verified Opportunities"
          foot={<>{s?.verified_emails ?? 0} exact email match{s?.verified_emails === 1 ? '' : 'es'} · {s?.holdouts ?? 0} withheld</>}
          onClick={() => onNavigate('resolved')}
        />
        <Tile
          tint="white"
          icon={<Brain className="h-6 w-6" />}
          value={<>{(s?.avg_intent_score ?? 0).toFixed(1)}<span className="text-lg text-ink-muted">/10</span></>}
          label="Avg Buyer Intent"
          foot="Readiness & budget score"
        />
        <Tile
          tint="azure"
          icon={<MailCheck className="h-6 w-6" />}
          value={s?.emails_sent ?? 0}
          label="Outreach Dispatched"
          foot={<>{s?.emails_sent_live ?? 0} live · {s?.emails_sent_sandbox ?? 0} sandbox · {s?.auto_sent ?? 0} auto</>}
          onClick={() => onNavigate('sent')}
        />
        <Tile
          tint="navy"
          icon={<Users className="h-6 w-6" />}
          value={s?.active_senders ?? 0}
          label="Active Mailboxes"
          foot={s?.dispatch_mode === 'smtp_live' ? 'Live SMTP rotation' : 'Sandbox rotation'}
        />
      </div>
    </section>
  );
}
