import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { api, ApiError } from './api';
import type { AutomationConfig, Health, HistoryEntry, Lead, LeadInquiry, LogEntry, Sender, Summary } from './types';

export interface Toast {
  id: number;
  kind: 'success' | 'error' | 'info';
  message: string;
}

interface Store {
  health: Health | null;
  leads: Lead[];
  summary: Summary | null;
  senders: Sender[];
  config: AutomationConfig | null;
  history: HistoryEntry[];
  logs: LogEntry[];
  samples: LeadInquiry[];
  streamStatus: 'live' | 'polling' | 'connecting';
  toasts: Toast[];
  batchRunning: boolean;
  pitchLeadId: string | null;
  openPitch: (leadId: string | null) => void;
  refresh: () => Promise<void>;
  verify: (lead: LeadInquiry) => Promise<Lead>;
  runBatch: (leads: LeadInquiry[]) => Promise<void>;
  sendNow: (leadId: string, opts?: { subject?: string; body?: string; force?: boolean }) => Promise<boolean>;
  setConfig: (patch: Partial<Pick<AutomationConfig, 'auto_send_enabled' | 'min_score_threshold' | 'pacing_delay_seconds'>>) => Promise<void>;
  resetSession: () => Promise<void>;
  clearLogs: () => void;
  toast: (kind: Toast['kind'], message: string) => void;
}

const Ctx = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside provider');
  return s;
}

const REFRESH_SOURCES = new Set(['Sandbox Dispatch', 'SMTP Dispatch', 'Autopilot', 'Batch', 'CRM', 'Session']);

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [health, setHealth] = useState<Health | null>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [senders, setSenders] = useState<Sender[]>([]);
  const [config, setConfigState] = useState<AutomationConfig | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [samples, setSamples] = useState<LeadInquiry[]>([]);
  const [streamStatus, setStreamStatus] = useState<Store['streamStatus']>('connecting');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [batchRunning, setBatchRunning] = useState(false);
  const [pitchLeadId, setPitchLeadId] = useState<string | null>(null);
  const lastLogId = useRef(0);
  const logFloor = useRef(0);
  const refreshTimer = useRef<number | null>(null);
  const toastSeq = useRef(0);

  const toast = useCallback((kind: Toast['kind'], message: string) => {
    const id = ++toastSeq.current;
    setToasts((t) => [...t, { id, kind, message }].slice(-4));
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const refresh = useCallback(async () => {
    const [h, l, s, hist] = await Promise.allSettled([api.health(), api.leads(), api.senders(), api.history()]);
    if (h.status === 'fulfilled') {
      setHealth(h.value);
      setConfigState(h.value.outreach);
    }
    if (l.status === 'fulfilled') {
      setLeads(l.value.leads);
      setSummary(l.value.summary);
    }
    if (s.status === 'fulfilled') setSenders(s.value.senders);
    if (hist.status === 'fulfilled') setHistory(hist.value.history);
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => void refresh(), 350);
  }, [refresh]);

  const ingestLogs = useCallback((items: LogEntry[]) => {
    const fresh = items.filter((e) => e.id > lastLogId.current && e.id > logFloor.current);
    if (!fresh.length) return;
    lastLogId.current = fresh[fresh.length - 1].id;
    setLogs((prev) => [...prev, ...fresh].slice(-600));
    if (fresh.some((e) => REFRESH_SOURCES.has(e.source))) scheduleRefresh();
  }, [scheduleRefresh]);

  // Initial load
  useEffect(() => {
    void refresh();
    api.samples().then((r) => setSamples(r.samples)).catch(() => undefined);
  }, [refresh]);

  // Live event log: Server-Sent Events with polling fallback
  useEffect(() => {
    let es: EventSource | null = null;
    let pollTimer: number | null = null;
    let failures = 0;
    let disposed = false;

    const startPolling = () => {
      setStreamStatus('polling');
      const tick = async () => {
        try {
          const r = await api.logs(lastLogId.current);
          ingestLogs(r.logs);
        } catch { /* gateway offline */ }
        if (!disposed) pollTimer = window.setTimeout(tick, 1500);
      };
      void tick();
    };

    if (typeof EventSource === 'undefined') {
      startPolling();
    } else {
      es = new EventSource(`/api/v1/logs/stream?after=${lastLogId.current}`);
      es.addEventListener('open', () => { failures = 0; setStreamStatus('live'); });
      es.addEventListener('log', (ev) => {
        try { ingestLogs([JSON.parse((ev as MessageEvent).data) as LogEntry]); } catch { /* ignore */ }
      });
      es.addEventListener('error', () => {
        failures += 1;
        if (failures >= 4 && es) {
          es.close();
          es = null;
          startPolling();
        } else {
          setStreamStatus('connecting');
        }
      });
    }

    // Periodic health/quota telemetry
    const hb = window.setInterval(() => {
      api.health().then((h) => { setHealth(h); setConfigState(h.outreach); }).catch(() => undefined);
    }, 10000);

    return () => {
      disposed = true;
      es?.close();
      if (pollTimer) window.clearTimeout(pollTimer);
      window.clearInterval(hb);
    };
  }, [ingestLogs]);

  const upsertLead = useCallback((lead: Lead) => {
    setLeads((prev) => [lead, ...prev.filter((l) => l.lead_id !== lead.lead_id)]);
  }, []);

  const verify = useCallback(async (lead: LeadInquiry) => {
    try {
      const res = await api.verify(lead);
      upsertLead(res);
      scheduleRefresh();
      if (res.auto_send_result) toast('success', `Autopilot emailed ${res.first_name} via ${res.auto_send_result.sender_name}`);
      return res;
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Verification failed');
      throw e;
    }
  }, [scheduleRefresh, toast, upsertLead]);

  const runBatch = useCallback(async (batch: LeadInquiry[]) => {
    if (!batch.length) return;
    setBatchRunning(true);
    try {
      for (let i = 0; i < batch.length; i += 100) {
        await api.verifyBatch(batch.slice(i, i + 100));
      }
      await refresh();
      toast('success', `Batch verified ${batch.length} lead${batch.length === 1 ? '' : 's'}`);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Batch failed');
    } finally {
      setBatchRunning(false);
    }
  }, [refresh, toast]);

  const sendNow = useCallback(async (leadId: string, opts: { subject?: string; body?: string; force?: boolean } = {}) => {
    try {
      const r = await api.send(leadId, opts);
      upsertLead(r.lead);
      scheduleRefresh();
      toast('success', `Email ${r.dry_run ? 'sandbox-dispatched' : 'sent'} to ${r.recipient_email} via ${r.sender_name}`);
      return true;
    } catch (e) {
      const msg = e instanceof ApiError && e.status === 409 ? `${e.message}` : e instanceof Error ? e.message : 'Send failed';
      toast('error', msg);
      return false;
    }
  }, [scheduleRefresh, toast, upsertLead]);

  const setConfig = useCallback<Store['setConfig']>(async (patch) => {
    try {
      const c = await api.setConfig(patch);
      setConfigState(c);
      if (patch.auto_send_enabled !== undefined) {
        toast(patch.auto_send_enabled ? 'success' : 'info',
          `Autonomous Auto-Send ${patch.auto_send_enabled ? 'ENABLED' : 'disabled'}`);
      }
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Config update failed');
    }
  }, [toast]);

  const resetSession = useCallback(async () => {
    await api.reset();
    setPitchLeadId(null);
    await refresh();
    toast('info', 'Session store cleared');
  }, [refresh, toast]);

  const clearLogs = useCallback(() => {
    logFloor.current = lastLogId.current;
    setLogs([]);
  }, []);

  const value = useMemo<Store>(() => ({
    health, leads, summary, senders, config, history, logs, samples, streamStatus, toasts, batchRunning,
    pitchLeadId, openPitch: setPitchLeadId, refresh, verify, runBatch, sendNow, setConfig, resetSession, clearLogs, toast,
  }), [health, leads, summary, senders, config, history, logs, samples, streamStatus, toasts, batchRunning,
    pitchLeadId, refresh, verify, runBatch, sendNow, setConfig, resetSession, clearLogs, toast]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
