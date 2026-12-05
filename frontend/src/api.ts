import type {
  AutomationConfig, Health, HistoryEntry, Lead, LeadInquiry, LogEntry, PitchDraft, Sender, Summary,
} from './types';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const d = data as { detail?: unknown } | null;
    let msg = `HTTP ${res.status}`;
    if (d && typeof d === 'object' && 'detail' in d) {
      msg = typeof d.detail === 'string' ? d.detail : JSON.stringify(d.detail);
    }
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

const post = <T,>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) });

export const api = {
  health: () => request<Health>('/health'),
  samples: () => request<{ samples: LeadInquiry[] }>('/api/v1/samples'),
  verify: (lead: LeadInquiry) => post<Lead>('/api/v1/verify', lead),
  verifyBatch: (leads: LeadInquiry[]) =>
    post<{ results: (Lead | { lead_id: string; error: string })[]; summary: Summary }>('/api/v1/verify/batch', { leads }),
  leads: () => request<{ leads: Lead[]; summary: Summary }>('/api/v1/leads'),
  draft: (lead_id: string) => post<PitchDraft>('/api/v1/outreach/draft', { lead_id }),
  send: (lead_id: string, opts: { subject?: string; body?: string; force?: boolean } = {}) =>
    post<HistoryEntry & { lead: Lead; dry_run: boolean }>('/api/v1/outreach/send', { lead_id, ...opts }),
  history: () => request<{ history: HistoryEntry[] }>('/api/v1/outreach/history'),
  senders: () => request<{ senders: Sender[] } & AutomationConfig>('/api/v1/senders'),
  getConfig: () => request<AutomationConfig>('/api/v1/automation/config'),
  setConfig: (patch: Partial<Pick<AutomationConfig, 'auto_send_enabled' | 'min_score_threshold' | 'pacing_delay_seconds'>>) =>
    post<AutomationConfig>('/api/v1/automation/config', patch),
  logs: (after = 0) => request<{ logs: LogEntry[]; last_id: number }>(`/api/v1/logs?after=${after}`),
  reset: () => post<{ ok: boolean }>('/api/v1/session/reset', {}),
};
