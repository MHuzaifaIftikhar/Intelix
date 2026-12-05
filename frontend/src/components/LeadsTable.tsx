import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Download, FileUp, ListChecks, Loader2, PenLine, PlayCircle, RotateCcw, Search, Send } from 'lucide-react';
import { useStore } from '../store';
import type { Lead, LeadInquiry } from '../types';
import { btn, Card, CategoryPill, cx, EmailStatusPill, fmtTime, ScoreBar, SectionTitle } from './ui';

export const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'holdout', label: 'Ambiguous Holdout' },
  { key: 'spam', label: 'Spam Blocked' },
  { key: 'sent', label: 'Email Sent' },
  { key: 'notsent', label: 'Not Sent' },
] as const;
export type FilterKey = (typeof FILTERS)[number]['key'];

function matchFilter(l: Lead, f: FilterKey): boolean {
  switch (f) {
    case 'resolved': return l.category === 'resolved';
    case 'holdout': return l.category === 'holdout';
    case 'spam': return l.category === 'spam';
    case 'sent': return l.email_status === 'Sent';
    case 'notsent': return l.sendable && l.email_status !== 'Sent';
    default: return true;
  }
}

// --- CSV / JSON ingestion -------------------------------------------------
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

const ALIASES: Record<keyof LeadInquiry, string[]> = {
  lead_id: ['lead_id', 'id', 'leadid'],
  first_name: ['first_name', 'firstname', 'name', 'prospect_name', 'prospect'],
  location: ['location', 'city', 'address'],
  zip_code: ['zip_code', 'zip', 'postal_code'],
  service_requested: ['service_requested', 'query', 'service', 'inquiry', 'request', 'description'],
  masked_email: ['masked_email', 'email_mask', 'email'],
  masked_phone: ['masked_phone', 'phone_mask', 'phone', 'number'],
  candidate_email: ['candidate_email'],
  candidate_phone: ['candidate_phone'],
};

function normalizeRecord(raw: Record<string, unknown>, idx: number): LeadInquiry | null {
  const lower: Record<string, string> = {};
  Object.entries(raw).forEach(([k, v]) => { lower[k.trim().toLowerCase().replace(/\s+/g, '_')] = v == null ? '' : String(v).trim(); });
  const pick = (k: keyof LeadInquiry) => ALIASES[k].map((a) => lower[a]).find((v) => v) ?? '';
  const lead: LeadInquiry = {
    lead_id: pick('lead_id') || `upload-${Date.now().toString(36)}-${idx}`,
    first_name: pick('first_name'),
    location: pick('location') || pick('zip_code'),
    zip_code: pick('zip_code') || null,
    service_requested: pick('service_requested'),
    masked_email: pick('masked_email'),
    masked_phone: pick('masked_phone') || null,
    candidate_email: pick('candidate_email') || null,
    candidate_phone: pick('candidate_phone') || null,
  };
  if (lead.masked_email && !/^[^@]+@[^@]+$/.test(lead.masked_email)) lead.masked_email = '';
  if (!lead.first_name || !lead.location || !lead.service_requested) return null;
  return lead;
}

async function readLeadsFile(file: File): Promise<{ leads: LeadInquiry[]; skipped: number }> {
  const text = await file.text();
  let records: Record<string, unknown>[] = [];
  if (file.name.toLowerCase().endsWith('.json') || text.trim().startsWith('[') || text.trim().startsWith('{')) {
    const data = JSON.parse(text) as unknown;
    const arr = Array.isArray(data) ? data : (data as { leads?: unknown[] }).leads ?? [];
    records = arr.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object');
  } else {
    const rows = parseCsv(text);
    const [header, ...body] = rows;
    records = body.map((r) => Object.fromEntries((header ?? []).map((h, i) => [h, r[i] ?? ''])));
  }
  const leads = records.map(normalizeRecord).filter((x): x is LeadInquiry => !!x);
  return { leads, skipped: records.length - leads.length };
}

// --------------------------------------------------------------------------
export function LeadsTable({ filter, onFilter, search, onSearch }: { filter: FilterKey; onFilter: (f: FilterKey) => void; search: string; onSearch: (q: string) => void }) {
  const { leads, samples, runBatch, batchRunning, openPitch, sendNow, resetSession, toast, config } = useStore();
  const q = search;
  const setQ = onSearch;
  const [sendingId, setSendingId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.key, leads.filter((l) => matchFilter(l, f.key)).length])) as Record<FilterKey, number>,
    [leads],
  );

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return leads
      .filter((l) => matchFilter(l, filter))
      .filter((l) =>
        !needle || [l.first_name, l.location, l.lead_id, l.confirmed_email, l.masked_email, l.service_requested, l.sender_email]
          .some((v) => (v ?? '').toLowerCase().includes(needle)),
      )
      .sort((a, b) => b.lead_score - a.lead_score || b.processed_at.localeCompare(a.processed_at));
  }, [leads, filter, q]);

  const onUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { leads: parsed, skipped } = await readLeadsFile(file);
      if (!parsed.length) { toast('error', 'No valid leads found (need first_name, location, service_requested).'); return; }
      toast('info', `Uploading ${parsed.length} leads${skipped ? ` (${skipped} skipped)` : ''}…`);
      await runBatch(parsed);
    } catch {
      toast('error', 'Could not parse file. Use CSV with headers or a JSON array.');
    }
  };

  const quickSend = async (l: Lead) => {
    setSendingId(l.lead_id);
    await sendNow(l.lead_id);
    setSendingId(null);
  };

  return (
    <Card className="p-5">
      <SectionTitle
        icon={<ListChecks className="h-4 w-4" />}
        title="Leads Queue"
        subtitle={`Verified leads, holdouts & outreach status · ${config?.auto_send_enabled ? `Autopilot sending ≥ ${config.min_score_threshold}` : 'Autopilot off'}`}
        right={
          <div className="flex flex-wrap gap-2">
            <button className={btn.primary} disabled={batchRunning || !samples.length} onClick={() => void runBatch(samples)}>
              {batchRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlayCircle className="h-3.5 w-3.5" />}
              Verify & Auto-Pitch All Presets
            </button>
            <button className={btn.secondary} disabled={batchRunning} onClick={() => fileRef.current?.click()}>
              <FileUp className="h-3.5 w-3.5" /> Upload CSV / JSON
            </button>
            <input ref={fileRef} type="file" accept=".csv,.json,text/csv,application/json" className="hidden" onChange={onUpload} />
            <a className={btn.secondary} href="/api/v1/leads/export.csv" download>
              <Download className="h-3.5 w-3.5" /> Export CSV
            </a>
            <button className={btn.ghost} onClick={() => { if (window.confirm('Clear all leads and send history from this session?')) void resetSession(); }}>
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
          </div>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-xl border border-line/70 bg-canvas p-0.5">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => onFilter(f.key)}
              className={cx(
                'flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition',
                filter === f.key ? 'bg-white text-brand-darker shadow-sm' : 'text-ink-muted hover:text-ink',
              )}
            >
              {f.label}
              <span className={cx('rounded-full px-1.5 text-[10px]', filter === f.key ? 'bg-sky text-brand-dark' : 'bg-white')}>{counts[f.key]}</span>
            </button>
          ))}
        </div>
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, location…" className="glass-input w-full rounded-lg py-1.5 pl-8 pr-2.5 text-xs" />
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-line/70 bg-canvas">
        <table className="w-full min-w-[920px] text-left text-xs">
          <thead>
            <tr className="border-b border-line/50 text-[10px] uppercase tracking-wider text-ink-muted">
              <th className="px-3 py-2.5 font-semibold">Lead</th>
              <th className="px-3 py-2.5 font-semibold">Masked → Confirmed</th>
              <th className="px-3 py-2.5 font-semibold">Verification</th>
              <th className="px-3 py-2.5 font-semibold">Intent</th>
              <th className="px-3 py-2.5 font-semibold">Email Status</th>
              <th className="px-3 py-2.5 font-semibold">Sender / Sent At</th>
              <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-10 text-center text-ink-muted">
                  {leads.length ? 'No leads match this filter.' : 'No leads yet — run the presets batch or upload a CSV/JSON file.'}
                </td>
              </tr>
            )}
            {rows.map((l) => (
              <tr key={l.lead_id} className="border-b border-line/25 transition last:border-0 hover:bg-canvas">
                <td className="max-w-[220px] px-3 py-2.5">
                  <div className="font-semibold text-ink">{l.first_name}</div>
                  <div className="truncate text-[11px] text-ink-muted" title={l.service_requested}>{l.location}</div>
                  <div className="truncate font-mono text-[10px] text-ink-muted/70">{l.lead_id}</div>
                </td>
                <td className="px-3 py-2.5">
                  <div className="font-mono text-[11px] text-ink-muted">{l.masked_email || '—'}</div>
                  <div className={cx('font-mono text-[11px] font-semibold', l.confirmed_email ? 'text-emerald-700' : 'text-ink-muted/60')}>
                    {l.confirmed_email ?? 'withheld'}
                  </div>
                </td>
                <td className="px-3 py-2.5"><CategoryPill category={l.category} /></td>
                <td className="px-3 py-2.5" title={l.score_reasoning}><ScoreBar score={l.lead_score} /></td>
                <td className="px-3 py-2.5"><EmailStatusPill lead={l} /></td>
                <td className="px-3 py-2.5">
                  {l.sender_email ? (
                    <>
                      <div className="font-medium text-ink">{l.sender_name}</div>
                      <div className="text-[10px] text-ink-muted">{fmtTime(l.sent_at)} · {l.dispatch_mode === 'smtp_live' ? 'live' : 'sandbox'}</div>
                    </>
                  ) : <span className="text-ink-muted/60">—</span>}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <div className="inline-flex gap-1">
                    <button className={btn.secondary + ' !px-2.5 !py-1.5'} disabled={!l.sendable} onClick={() => openPitch(l.lead_id)} title={l.sendable ? 'Draft / Send Email' : 'Blocked by Zero-Hallucination Gate'}>
                      <PenLine className="h-3.5 w-3.5" /> Draft / Send
                    </button>
                    <button
                      className={btn.primary + ' !px-2.5 !py-1.5'}
                      disabled={!l.sendable || l.email_status === 'Sent' || sendingId === l.lead_id}
                      onClick={() => void quickSend(l)}
                      title="1-click send with AI pitch"
                    >
                      {sendingId === l.lead_id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
