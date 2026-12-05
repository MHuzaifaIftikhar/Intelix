import { ArrowRightLeft, History, Lock, MailCheck, Server, ShieldCheck, Users } from 'lucide-react';
import { useStore } from '../store';
import { Card, cx, fmtTime, Pill, SectionTitle } from './ui';

export function SenderPoolView() {
  const { senders, config, history } = useStore();
  const totalSent = senders.reduce((a, s) => a + s.sent_count, 0);

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <SectionTitle
          icon={<Users className="h-4 w-4" />}
          title="Sender Mailboxes"
          subtitle="Automatic round-robin rotation across active mailboxes with dedicated rep continuity on follow-ups"
          right={
            <div className="flex flex-wrap gap-1.5">
              <Pill tone={config?.dry_run ? 'brand' : 'red'} icon={<ShieldCheck className="h-3 w-3" />}>
                {config?.dry_run ? 'Sandbox dry-run (no network)' : 'LIVE SMTP'}
              </Pill>
              <Pill tone="slate">{config?.live_mailboxes_configured ? 'mailboxes.json loaded' : 'Built-in sandbox personas'}</Pill>
            </div>
          }
        />

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {senders.map((s) => {
            const share = totalSent ? Math.round((s.sent_count / totalSent) * 100) : 0;
            return (
              <div key={s.email} className={cx('glass-card-brand relative rounded-2xl p-4', s.next_in_rotation && 'ring-2 ring-brand/60')}>
                {s.next_in_rotation && (
                  <span className="absolute -top-2 right-3 rounded-full bg-brand px-2 py-0.5 text-[10px] font-bold text-white shadow">Next in rotation</span>
                )}
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-brand to-brand-darker text-sm font-bold text-white">
                    {s.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-ink">{s.from_name}</div>
                    <div className="truncate font-mono text-[11px] text-ink-muted">{s.email}</div>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-1">
                  <Pill tone={s.status === 'missing_credentials' ? 'amber' : 'green'}>
                    {s.status === 'sandbox' ? 'Sandbox' : s.status === 'ready' ? 'Ready' : 'Missing credentials'}
                  </Pill>
                  <Pill tone={s.mode === 'live' ? 'red' : 'brand'}>{s.mode === 'live' ? 'Live' : 'Dry-Run'}</Pill>
                  <Pill tone="slate" icon={<Lock className="h-3 w-3" />}>{s.use_ssl ? 'SSL/TLS' : 'STARTTLS'}</Pill>
                  {s.is_default && <Pill tone="violet">Default</Pill>}
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-white py-1.5">
                    <div className="text-lg font-extrabold text-ink">{s.sent_count}</div>
                    <div className="text-[10px] text-ink-muted">sent</div>
                  </div>
                  <div className="rounded-lg bg-white py-1.5">
                    <div className="text-lg font-extrabold text-ink">{s.assigned_recipients}</div>
                    <div className="text-[10px] text-ink-muted">owned leads</div>
                  </div>
                  <div className="rounded-lg bg-white py-1.5">
                    <div className="text-lg font-extrabold text-ink">{share}%</div>
                    <div className="text-[10px] text-ink-muted">load</div>
                  </div>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white">
                  <div className="h-full rounded-full bg-gradient-to-r from-brand to-aqua transition-all" style={{ width: `${share}%` }} />
                </div>
                <div className="mt-2 flex items-center justify-between text-[10px] text-ink-muted">
                  <span className="flex items-center gap-1"><Server className="h-3 w-3" />{s.smtp_host}{s.mode === 'live' ? `:${s.smtp_port}` : ''}</span>
                  <span>last: {fmtTime(s.last_sent_at)}</span>
                </div>
              </div>
            );
          })}
          {!senders.length && <div className="text-xs text-ink-muted">No senders configured.</div>}
        </div>

        <div className="mt-4 flex items-start gap-2 rounded-xl border border-line/70 bg-canvas p-3 text-[11px] text-ink-muted">
          <ArrowRightLeft className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
          <p>
          New recipients rotate across valid mailboxes (<span className="font-mono">lead_index % len(senders)</span>). Follow-ups to an
          already-contacted recipient are locked to the original sender. Configure live mailboxes in{' '}
          <span className="font-mono">email_automation/mailboxes.json</span> (git-ignored; see <span className="font-mono">mailboxes.example.json</span>).
          </p>
        </div>
      </Card>

      <Card className="p-5">
        <SectionTitle icon={<History className="h-4 w-4" />} title="Outreach History" subtitle="Every dispatch, newest first" />
        <div className="overflow-x-auto rounded-xl border border-line/70 bg-canvas">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead>
              <tr className="border-b border-line/50 text-[10px] uppercase tracking-wider text-ink-muted">
                <th className="px-3 py-2">Sent</th><th className="px-3 py-2">Recipient</th><th className="px-3 py-2">Sender</th>
                <th className="px-3 py-2">Subject</th><th className="px-3 py-2">Mode</th>
              </tr>
            </thead>
            <tbody>
              {history.length === 0 && (
                <tr><td colSpan={5} className="px-3 py-8 text-center text-ink-muted">No emails dispatched yet.</td></tr>
              )}
              {history.map((h, i) => (
                <tr key={`${h.lead_id}-${h.sent_at}-${i}`} className="border-b border-line/25 last:border-0">
                  <td className="px-3 py-2 tabular-nums text-ink-muted">{fmtTime(h.sent_at)}</td>
                  <td className="px-3 py-2"><div className="font-semibold">{h.first_name}</div><div className="font-mono text-[10px] text-ink-muted">{h.recipient_email}</div></td>
                  <td className="px-3 py-2">{h.sender_name}{h.is_followup && <Pill tone="violet" className="ml-1">follow-up</Pill>}</td>
                  <td className="max-w-[260px] truncate px-3 py-2" title={h.subject}>{h.subject}</td>
                  <td className="px-3 py-2">
                    <div className="flex gap-1">
                      <Pill tone={h.mode === 'smtp_live' ? 'red' : 'brand'} icon={<MailCheck className="h-3 w-3" />}>{h.mode === 'smtp_live' ? 'Live' : 'Sandbox'}</Pill>
                      {h.auto_sent && <Pill tone="green">Auto</Pill>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
