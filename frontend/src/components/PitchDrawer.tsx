import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Bot, Loader2, Mail, RefreshCw, Send, ShieldCheck, UserRound, X } from 'lucide-react';
import { api } from '../api';
import { useStore } from '../store';
import type { PitchDraft } from '../types';
import { btn, cx, EmailStatusPill, Pill, ScoreBar } from './ui';

export function PitchDrawer() {
  const { pitchLeadId, openPitch, leads, sendNow, toast } = useStore();
  const lead = leads.find((l) => l.lead_id === pitchLeadId) ?? null;
  const [draft, setDraft] = useState<PitchDraft | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [force, setForce] = useState(false);

  const generate = useCallback(async (id: string) => {
    setLoading(true);
    try {
      const d = await api.draft(id);
      setDraft(d);
      setSubject(d.subject);
      setBody(d.body);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Draft failed');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    setForce(false);
    if (!pitchLeadId) { setDraft(null); return; }
    const existing = leads.find((l) => l.lead_id === pitchLeadId);
    if (existing?.draft) {
      setDraft(existing.draft);
      setSubject(existing.email_status === 'Sent' && existing.subject ? existing.subject : existing.draft.subject);
      setBody(existing.email_status === 'Sent' && existing.body ? existing.body : existing.draft.body);
    } else {
      void generate(pitchLeadId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pitchLeadId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') openPitch(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openPitch]);

  if (!pitchLeadId || !lead) return null;
  const alreadySent = lead.email_status === 'Sent';

  const dispatch = async () => {
    setSending(true);
    const ok = await sendNow(lead.lead_id, { subject, body, force: alreadySent && force });
    setSending(false);
    if (ok) openPitch(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-ink/25 backdrop-blur-[2px]" onClick={() => openPitch(null)}>
      <aside
        onClick={(e) => e.stopPropagation()}
        className="drawer-in flex h-full w-full max-w-xl flex-col border-l border-line/70 bg-white/85 shadow-2xl backdrop-blur-2xl"
      >
        <div className="flex items-start justify-between border-b border-line/50 p-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-ink">{lead.first_name}</h2>
              <EmailStatusPill lead={lead} />
            </div>
            <p className="font-mono text-xs text-emerald-700">{lead.confirmed_email}</p>
            <p className="text-[11px] text-ink-muted">{lead.location}</p>
          </div>
          <button onClick={() => openPitch(null)} className="rounded-lg p-1.5 text-ink-muted hover:bg-white hover:text-ink" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Sender persona */}
          <div className="flex items-center gap-3 rounded-xl border border-line/70 bg-gradient-to-r from-sky to-white p-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand text-white"><UserRound className="h-4 w-4" /></div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Assigned rotating sender</div>
              <div className="truncate text-xs font-bold text-ink">{draft?.sender_from ?? (draft ? `${draft.sender_name}` : '…')}</div>
              <div className="truncate font-mono text-[10px] text-ink-muted">{draft?.sender_email}</div>
            </div>
            <div className="flex flex-col items-end gap-1">
              {draft?.is_followup && <Pill tone="violet">Follow-up continuity</Pill>}
              <Pill tone={draft?.dry_run === false ? 'red' : 'brand'}>{draft?.dry_run === false ? 'LIVE SMTP' : 'Sandbox dry-run'}</Pill>
            </div>
          </div>

          <div className="rounded-xl border border-line/70 bg-canvas p-3 text-xs">
            <div className="mb-1 flex items-center justify-between">
              <span className="font-semibold text-ink-muted">Inquiry</span>
              <ScoreBar score={lead.lead_score} />
            </div>
            <p className="whitespace-pre-line text-ink">{lead.service_requested}</p>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-ink">Subject</label>
              <button className={btn.primary + ' !py-1'} disabled={loading} onClick={() => void generate(lead.lead_id)}>
                <RefreshCw className={cx('h-3 w-3', loading && 'animate-spin')} /> Regenerate with AI
              </button>
            </div>
            <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} className="glass-input w-full rounded-lg px-3 py-2 text-xs font-semibold" disabled={loading} />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-ink">Body</label>
            <div className="relative">
              <textarea
                rows={15}
                value={body}
                maxLength={10000}
                onChange={(e) => setBody(e.target.value)}
                disabled={loading}
                className="glass-input w-full resize-none rounded-lg p-3 font-mono text-xs leading-relaxed"
              />
              {loading && (
                <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-white">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-brand" />
                  <span className="text-xs font-medium text-ink-muted">Generating tailored warm pitch…</span>
                </div>
              )}
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-ink-muted">
              <span className="flex items-center gap-1"><Bot className="h-3 w-3" /> {draft?.model ?? '—'}</span>
              <span>{body.trim().split(/\s+/).filter(Boolean).length} words</span>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Recipient passed the Zero-Hallucination mask gate ({lead.match_method}). Dispatch is idempotent — this address can't be double-emailed.
          </div>

          {alreadySent && (
            <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
              <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} className="mt-0.5 accent-brand" />
              <span className="flex items-start gap-1">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Already sent {lead.sent_at ? `at ${new Date(lead.sent_at).toLocaleString()}` : ''} via {lead.sender_name}. Tick to force a follow-up (same sender).
              </span>
            </label>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line/50 p-3">
          <span className="flex items-center gap-1 text-[11px] text-ink-muted"><Mail className="h-3.5 w-3.5" /> to {lead.confirmed_email}</span>
          <div className="flex gap-2">
            <button className={btn.ghost} onClick={() => openPitch(null)}>Cancel</button>
            <button className={btn.primary} disabled={loading || sending || !subject.trim() || !body.trim() || (alreadySent && !force)} onClick={dispatch}>
              {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              Dispatch Email
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
