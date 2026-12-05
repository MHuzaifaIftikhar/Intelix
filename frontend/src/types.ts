export type EmailStatus = 'Sent' | 'Not Sent' | 'Waiting' | 'Failed';
export type LeadCategory = 'resolved' | 'holdout' | 'spam' | 'unresolved';

export interface LeadInquiry {
  lead_id: string;
  first_name: string;
  location: string;
  zip_code?: string | null;
  service_requested: string;
  masked_email: string;
  masked_phone?: string | null;
  candidate_email?: string | null;
  candidate_phone?: string | null;
}

export interface PitchDraft {
  lead_id: string;
  subject: string;
  body: string;
  sender_name: string;
  sender_email: string;
  sender_from?: string;
  model: string;
  recipient_email: string | null;
  is_followup: boolean;
  dry_run: boolean;
  drafted_at: string;
}

export interface AutoSendResult {
  recipient_email: string;
  sender_email: string;
  sender_name: string;
  subject: string;
  sent_at: string;
  mode: string;
}

export interface Lead {
  lead_id: string;
  first_name: string;
  location: string;
  service_requested: string;
  masked_email: string;
  masked_phone: string | null;
  status: string;
  category: LeadCategory;
  execution_mode: string;
  confirmed_email: string | null;
  confirmed_phone: string | null;
  email_evidence: string;
  phone_evidence: string;
  match_method: string;
  confidence: number;
  domain: string | null;
  profile_url: string | null;
  lead_score: number;
  score_reasoning: string;
  scoring_model: string;
  crm_eligible: boolean;
  crm_payload_preview: Record<string, unknown> | null;
  processed_at: string;
  email_status: EmailStatus;
  sendable: boolean;
  sent_at: string | null;
  sender_email: string | null;
  sender_name: string | null;
  assigned_sender_email: string | null;
  subject: string | null;
  body: string | null;
  pitch_model: string | null;
  dispatch_mode: string | null;
  auto_sent: boolean;
  is_followup: boolean;
  send_count: number;
  last_error: string | null;
  draft: PitchDraft | null;
  auto_send_result?: AutoSendResult | null;
  judge_quota_remaining?: number;
}

export interface Summary {
  leads_processed: number;
  verified_contacts: number;
  verified_emails: number;
  false_positives: number;
  avg_intent_score: number;
  spam_blocked: number;
  holdouts: number;
  emails_sent: number;
  emails_sent_live: number;
  emails_sent_sandbox: number;
  auto_sent: number;
  failed: number;
  duplicates_blocked: number;
  gate_rejections: number;
  waiting: number;
  not_sent: number;
  active_senders: number;
  dispatch_mode: string;
}

export interface AutomationConfig {
  auto_send_enabled: boolean;
  min_score_threshold: number;
  pacing_delay_seconds: number;
  dry_run: boolean;
  dispatch_mode: string;
  live_mailboxes_configured: boolean;
  force_dry_run: boolean;
  active_senders: number;
}

export interface Health {
  status: string;
  lock_code: string | null;
  mode: 'demo' | 'live_upstream';
  integrity_seal_active: boolean;
  anti_debug_lock_active: boolean;
  evaluation_expires_at: string;
  ai_provider: string;
  judge_quota_remaining: number;
  judge_quota_max: number;
  outreach: AutomationConfig;
}

export interface Sender {
  name: string;
  email: string;
  from_name: string;
  smtp_host: string;
  smtp_port: number;
  use_ssl: boolean;
  mode: 'live' | 'dry_run';
  status: 'sandbox' | 'ready' | 'missing_credentials';
  is_default: boolean;
  sent_count: number;
  assigned_recipients: number;
  last_sent_at: string | null;
  next_in_rotation: boolean;
}

export interface LogEntry {
  id: number;
  timestamp: string;
  level: 'info' | 'success' | 'warn' | 'error';
  source: string;
  message: string;
  lead_id: string | null;
}

export interface HistoryEntry {
  lead_id: string;
  first_name: string;
  recipient_email: string;
  sender_email: string;
  sender_name: string;
  subject: string;
  sent_at: string;
  mode: string;
  auto_sent: boolean;
  is_followup: boolean;
  lead_score: number;
}
