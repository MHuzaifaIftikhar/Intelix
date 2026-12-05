import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, ReactNode } from 'react';
import {
  Ban, Brain, Check, ChevronRight, Database, FlaskConical, Loader2, Mail, PenLine, ScanSearch, Send, ShieldCheck, Sparkles, Wand2, X,
} from 'lucide-react';
import { useStore } from '../store';
import type { Lead, LeadInquiry } from '../types';
import { btn, Card, CategoryPill, cx, EmailStatusPill, Pill, ScoreGauge, SectionTitle } from './ui';

type StageState = 'idle' | 'running' | 'ok' | 'warn' | 'fail' | 'skip';
const STAGES: { key: string; label: string; icon: ReactNode }[] = [
  { key: 'seal', label: 'Integrity Check', icon: <ShieldCheck className="h-4 w-4" /> },
  { key: 'spam', label: 'Spam Filter', icon: <Ban className="h-4 w-4" /> },
  { key: 'mask', label: 'Pattern Match', icon: <ScanSearch className="h-4 w-4" /> },
  { key: 'score', label: 'Intent Score', icon: <Brain className="h-4 w-4" /> },
  { key: 'crm', label: 'CRM & Outreach', icon: <Database className="h-4 w-4" /> },
];

const PRESET_META: Record<string, { label: string; hint: string }> = {
  'demo-enterprise-ecom': { label: 'Elena · Velora Labs', hint: 'B2B E-Commerce · $10k–$20k · Austin' },
  'demo-smb-webmail': { label: 'Marcus · QuickBooks', hint: 'LLC Accounting · Urgent · Denver' },
  'demo-shopify-apparel': { label: 'Nadia · Solaris Studio', hint: 'Shopify Redesign · $5k–$10k · Miami' },
  'demo-wordpress-store': { label: 'Devon · Crestline Co', hint: 'WooCommerce Catalog · St. Louis' },
  'demo-saas-mobile': { label: 'Priya · Kinetix AI', hint: 'Enterprise Mobile App · $20k+ · Seattle' },
  'demo-seo-retainer': { label: 'Liam · Northstar Ops', hint: 'Technical SEO Retainer · Toronto' },
  'demo-ambiguous-holdout': { label: 'Alex · Held for Review', hint: 'Multiple matches → 0 false positives' },
  'demo-spam-gate': { label: 'Bot Submission', hint: 'Gibberish → filtered in <5ms' },
};

const EMPTY: LeadInquiry = {
  lead_id: '',
  first_name: '',
  location: '',
  masked_email: '',
  masked_phone: '',
  candidate_email: '',
  service_requested: '',
};

function finalStages(lead: Lead): StageState[] {
  if (lead.category === 'spam') return ['ok', 'fail', 'skip', 'skip', 'skip'];
  const mask: StageState = lead.confirmed_email ? 'ok' : 'warn';
  const score: StageState = lead.lead_score >= 7 ? 'ok' : lead.lead_score > 1 ? 'warn' : 'fail';
  const crm: StageState = lead.email_status === 'Sent' ? 'ok' : lead.crm_eligible ? 'ok' : 'warn';
  return ['ok', 'ok', mask, score, crm];
}

function PipelineVisualizer({ states, lead }: { states: StageState[]; lead: Lead | null }) {
  const caption = (i: number): string => {
    const s = states[i];
    if (s === 'running') return 'processing…';
    if (s === 'idle') return 'pending';
    if (s === 'skip') return 'short-circuited';
    if (!lead) return s === 'ok' ? 'passed' : '';
    switch (i) {
      case 0: return 'SHA-256 verified';
      case 1: return s === 'fail' ? 'blocked' : 'passed';
      case 2: return lead.confirmed_email ? 'exact match' : 'held out';
      case 3: return `${lead.lead_score}/10`;
      case 4: return lead.email_status === 'Sent' ? (lead.auto_sent ? 'auto-emailed' : 'emailed') : lead.crm_eligible ? 'CRM ready' : 'not eligible';
      default: return '';
    }
  };
  return (
    <div className="flex items-stretch gap-1 overflow-x-auto pb-1">
      {STAGES.map((st, i) => {
        const s = states[i];
        return (
          <div key={st.key} className="flex min-w-[118px] flex-1 items-center gap-1">
            <div
              className={cx(
                'flex-1 rounded-xl border px-2.5 py-2 transition-all duration-300',
                s === 'idle' && 'border-line/70 bg-canvas text-ink-muted',
                s === 'running' && 'pulse-ring border-brand bg-white text-brand-dark',
                s === 'ok' && 'border-emerald-200 bg-emerald-50 text-emerald-800',
                s === 'warn' && 'border-amber-200 bg-amber-50 text-amber-800',
                s === 'fail' && 'border-rose-200 bg-rose-50 text-rose-700',
                s === 'skip' && 'border-slate-200 bg-slate-50 text-slate-400',
              )}
            >
              <div className="flex items-center gap-1.5">
                {s === 'running' ? <Loader2 className="h-4 w-4 animate-spin" /> : s === 'ok' ? <Check className="h-4 w-4" /> : s === 'fail' ? <X className="h-4 w-4" /> : st.icon}
                <span className="text-[10px] font-bold uppercase tracking-wide">{i + 1}</span>
              </div>
              <div className="mt-1 text-[11px] font-semibold leading-tight">{st.label}</div>
              <div className="text-[10px] opacity-80">{caption(i)}</div>
            </div>
            {i < STAGES.length - 1 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-line" />}
          </div>
        );
      })}
    </div>
  );
}

const WILD = new Set(['*', '•', '·']);

function MaskAlignment({ masked, confirmed }: { masked: string; confirmed: string }) {
  const [ml, md] = masked.toLowerCase().split('@');
  const [cl, cd] = confirmed.toLowerCase().split('@');
  const renderPart = (m: string, c: string) => {
    // Provider-domain masks (g***l.com) resolve to the full provider
    const len = Math.max(m.length, c.length);
    return Array.from({ length: len }, (_, i) => {
      const mc = m[i];
      const cc = c[i];
      const wild = mc !== undefined && WILD.has(mc);
      const ok = mc !== undefined && cc !== undefined && (wild || mc === cc);
      return (
        <div key={i} className="flex flex-col items-center">
          <span className={cx('w-4 text-center font-mono text-[11px]', wild ? 'text-ink-muted/60' : 'text-ink-muted')}>{mc ?? '·'}</span>
          <span
            className={cx(
              'w-4 rounded text-center font-mono text-xs font-bold',
              !ok ? 'bg-rose-100 text-rose-700' : wild ? 'bg-sky text-brand-dark' : 'text-ink',
            )}
          >
            {cc ?? '·'}
          </span>
        </div>
      );
    });
  };
  const sameLen = ml?.length === cl?.length;
  return (
    <div className="rounded-xl border border-line/70 bg-canvas p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Masked → Confirmed character alignment</span>
        <Pill tone={sameLen ? 'green' : 'amber'} icon={<Check className="h-3 w-3" />}>
          {sameLen ? 'Position-exact' : 'Provider-resolved'}
        </Pill>
      </div>
      <div className="flex flex-wrap items-end gap-y-2 overflow-x-auto">
        <div className="flex gap-[1px]">{renderPart(ml ?? '', cl ?? '')}</div>
        <div className="mx-1 flex flex-col items-center">
          <span className="font-mono text-[11px] text-ink-muted">@</span>
          <span className="font-mono text-xs font-bold">@</span>
        </div>
        <div className="flex gap-[1px]">{renderPart(md ?? '', cd ?? '')}</div>
      </div>
      <div className="mt-2 flex gap-3 text-[10px] text-ink-muted">
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded bg-sky ring-1 ring-line" /> revealed wildcard</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded bg-white ring-1 ring-slate-300" /> visible anchor matched</span>
      </div>
    </div>
  );
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-semibold text-ink-muted">{label}</span>
      {children}
      {hint && <span className="mt-0.5 block text-[10px] text-ink-muted/80">{hint}</span>}
    </label>
  );
}

const inputCls = 'glass-input w-full rounded-lg px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted/50';

export function LiveUnmasker() {
  const { samples, verify, openPitch, sendNow, leads } = useStore();
  const [form, setForm] = useState<LeadInquiry>(EMPTY);
  const [states, setStates] = useState<StageState[]>(['idle', 'idle', 'idle', 'idle', 'idle']);
  const [result, setResult] = useState<Lead | null>(null);
  const [running, setRunning] = useState(false);
  const [sending, setSending] = useState(false);
  const timers = useRef<number[]>([]);

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  // Keep result card in sync with live store updates (e.g. sent status from drawer / autopilot)
  const liveResult = result ? leads.find((l) => l.lead_id === result.lead_id) ?? result : null;

  const set = (k: keyof LeadInquiry) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const loadPreset = (s: LeadInquiry) => {
    setForm({ ...EMPTY, ...s, masked_phone: s.masked_phone ?? '', candidate_email: '' });
    setResult(null);
    setStates(['idle', 'idle', 'idle', 'idle', 'idle']);
  };

  const run = async (inquiry: LeadInquiry) => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setRunning(true);
    setResult(null);
    const started = Date.now();
    // animate stages while the gateway works
    setStates(['running', 'idle', 'idle', 'idle', 'idle']);
    [1, 2, 3].forEach((i) =>
      timers.current.push(window.setTimeout(() => setStates((p) => p.map((s, j) => (j < i ? 'ok' : j === i ? 'running' : s)) as StageState[]), i * 380)),
    );
    const payload: LeadInquiry = {
      ...inquiry,
      lead_id: inquiry.lead_id || `custom-${Date.now().toString(36)}`,
      zip_code: inquiry.zip_code || (inquiry.location.match(/\b\d{5}\b/)?.[0] ?? null),
      masked_phone: inquiry.masked_phone || null,
      candidate_email: inquiry.candidate_email || null,
      candidate_phone: inquiry.candidate_phone || null,
    };
    try {
      const res = await verify(payload);
      const wait = Math.max(0, 1250 - (Date.now() - started));
      timers.current.push(window.setTimeout(() => {
        timers.current.forEach((t) => window.clearTimeout(t));
        const fin = finalStages(res);
        setStates(fin.map((s, i) => (i === 4 && s !== 'skip' ? 'running' : s)));
        timers.current.push(window.setTimeout(() => { setStates(finalStages(res)); setResult(res); setRunning(false); }, 380));
      }, wait));
    } catch {
      setStates((p) => p.map((s) => (s === 'running' ? 'fail' : s)) as StageState[]);
      setRunning(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!form.first_name || !form.location || !form.service_requested) return;
    void run(form);
  };

  const doSend = async () => {
    if (!liveResult) return;
    setSending(true);
    await sendNow(liveResult.lead_id);
    setSending(false);
  };

  return (
    <Card className="p-5">
      <SectionTitle
        icon={<Wand2 className="h-4 w-4" />}
        title="Lead Verification Studio"
        subtitle="Verify masked contact records, evaluate buyer readiness, and launch personalized outreach"
      />

      <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {samples.map((s) => {
          const meta = PRESET_META[s.lead_id] ?? { label: s.first_name, hint: s.location };
          return (
            <button
              key={s.lead_id}
              disabled={running}
              onClick={() => { loadPreset(s); void run(s); }}
              className={cx(
                'rounded-xl border bg-canvas px-3 py-2 text-left transition hover:-translate-y-0.5 hover:bg-white hover:shadow-md disabled:opacity-50',
                form.lead_id === s.lead_id ? 'border-brand ring-2 ring-line/60' : 'border-line/70',
              )}
            >
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                <Sparkles className="h-3.5 w-3.5 text-brand" /> {meta.label}
              </div>
              <div className="mt-0.5 truncate text-[10px] text-ink-muted">{meta.hint}</div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        <form onSubmit={submit} className="space-y-2.5 xl:col-span-2">
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="First Name"><input required className={inputCls} value={form.first_name} onChange={set('first_name')} placeholder="Elena" /></Field>
            <Field label="Location / ZIP"><input required className={inputCls} value={form.location} onChange={set('location')} placeholder="Austin, TX, 78701" /></Field>
            <Field label="Masked Email"><input className={cx(inputCls, 'font-mono')} value={form.masked_email} onChange={set('masked_email')} placeholder="e***a@v********s.io" /></Field>
            <Field label="Masked Phone"><input className={cx(inputCls, 'font-mono')} value={form.masked_phone ?? ''} onChange={set('masked_phone')} placeholder="(512) ***-0184" /></Field>
          </div>
          <Field label="Candidate Gate Tester (optional)" hint="Any public candidate email — only an exact mask match can pass.">
            <div className="relative">
              <FlaskConical className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-brand" />
              <input className={cx(inputCls, 'pl-8 font-mono')} value={form.candidate_email ?? ''} onChange={set('candidate_email')} placeholder="elena@veloralabs.io" />
            </div>
          </Field>
          <Field label="Service Request">
            <textarea required rows={5} className={cx(inputCls, 'resize-none leading-relaxed')} value={form.service_requested} onChange={set('service_requested')} placeholder={'Category: Web Development\nBudget: $10,000 - $19,999\nTimeline: ASAP'} />
          </Field>
          <div className="flex gap-2">
            <button type="submit" disabled={running} className={cx(btn.primary, 'flex-1')}>
              {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
              Verify & Score Lead
            </button>
            <button type="button" className={btn.secondary} onClick={() => { setForm(EMPTY); setResult(null); setStates(['idle', 'idle', 'idle', 'idle', 'idle']); }}>
              Clear
            </button>
          </div>
        </form>

        <div className="space-y-3 xl:col-span-3">
          <PipelineVisualizer states={states} lead={liveResult} />

          {!liveResult && (
            <div className="flex h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-line bg-white/30 text-center">
              {running ? (
                <>
                  <Loader2 className="mb-2 h-6 w-6 animate-spin text-brand" />
                  <p className="text-xs font-medium text-ink-muted">Running 5-stage verification pipeline…</p>
                </>
              ) : (
                <>
                  <ScanSearch className="mb-2 h-7 w-7 text-brand/40" />
                  <p className="text-xs font-medium text-ink-muted">Choose a sample lead above or enter an inquiry on the left to verify and score it.</p>
                </>
              )}
            </div>
          )}

          {liveResult && (
            <div className="fade-up rounded-xl border border-line/70 bg-canvas p-4">
              <div className="flex flex-wrap items-start gap-4">
                <ScoreGauge score={liveResult.lead_score} />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold text-ink">{liveResult.first_name}</span>
                    <span className="text-xs text-ink-muted">· {liveResult.location}</span>
                    <CategoryPill category={liveResult.category} />
                    <EmailStatusPill lead={liveResult} />
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 text-xs sm:grid-cols-2">
                    <div className="rounded-lg bg-white px-2.5 py-1.5">
                      <div className="text-[10px] font-semibold uppercase text-ink-muted">Confirmed Email</div>
                      <div className={cx('truncate font-mono font-semibold', liveResult.confirmed_email ? 'text-emerald-700' : 'text-ink-muted')}>
                        {liveResult.confirmed_email ?? 'withheld — no exact match'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-white px-2.5 py-1.5">
                      <div className="text-[10px] font-semibold uppercase text-ink-muted">Confirmed Phone</div>
                      <div className={cx('truncate font-mono font-semibold', liveResult.confirmed_phone ? 'text-emerald-700' : 'text-ink-muted')}>
                        {liveResult.confirmed_phone ?? 'withheld'}
                      </div>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-muted">
                    <span className="font-semibold text-ink">{liveResult.scoring_model}:</span> {liveResult.score_reasoning}
                  </p>
                  <div className="text-[10px] text-ink-muted">
                    match: <span className="font-mono">{liveResult.match_method}</span> · confidence {Math.round(liveResult.confidence * 100)}% · {liveResult.execution_mode}
                  </div>
                </div>
              </div>

              {liveResult.confirmed_email && liveResult.masked_email && (
                <div className="mt-3"><MaskAlignment masked={liveResult.masked_email} confirmed={liveResult.confirmed_email} /></div>
              )}

              {liveResult.email_status === 'Sent' && (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                  <Mail className="h-3.5 w-3.5" />
                  {liveResult.auto_sent ? 'Autopilot' : 'Manually'} emailed via <b>{liveResult.sender_name}</b> ({liveResult.sender_email}) ·{' '}
                  {liveResult.dispatch_mode === 'smtp_live' ? 'live SMTP' : 'sandbox dry-run'}
                </div>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                <button className={btn.secondary} disabled={!liveResult.sendable} onClick={() => openPitch(liveResult.lead_id)}>
                  <PenLine className="h-3.5 w-3.5" /> Preview / Edit AI Pitch
                </button>
                <button className={btn.primary} disabled={!liveResult.sendable || sending || liveResult.email_status === 'Sent'} onClick={doSend}>
                  {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  {liveResult.email_status === 'Sent' ? 'Already Sent' : 'Send Email Now'}
                </button>
                {!liveResult.sendable && (
                  <span className="self-center text-[11px] text-ink-muted">
                    Outreach unavailable ({liveResult.confirmed_email ? 'low intent score' : 'unverified email address'}).
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
