export type ConnectionRow = {
  account_group_id: string; execution_scope: string; imap_cursor:string; imap_validity:string; sync_lease_token:string; sync_lease_until:string;
  id: string; provider: string; owner_username: string; app_id: string; app_secret_cipher: string;
  access_token_cipher: string; refresh_token_cipher: string; token_expires_at: string; mailbox_id: string;
  folder_id: string; status: string; oauth_state: string; oauth_state_expires_at: string; last_sync_at: string;
  last_error: string; created_at: string; updated_at: string;
};

export type InboxRow = {
  mailbox_owner_username?:string; source_owned?:number;
  account_group_id: string;
  id: string; connection_id: string; provider_message_id: string; attachment_id: string; smtp_message_id: string;
  thread_id: string; sender_name: string; sender_email: string; subject: string; received_at: string; file_name: string;
  content_type: string; file_size: number; object_key: string; sha256: string; status: string; candidate_name: string;
  candidate_email: string; candidate_phone: string; resume_excerpt: string; linked_job_ids: string; suggested_job_ids: string;
  job_decision: string; job_reason: string; duplicate_talent_ids: string; talent_record_id: string; review_note: string; error_message: string; attempt_count: number;
  last_attempt_at: string; reviewed_by: string; reviewed_at: string; created_at: string; updated_at: string;
};

export type RunRow = {
  id: string; connection_id: string; trigger_type: string; status: string; scanned_count: number; imported_count: number;
  skipped_count: number; error_message: string; actor_username: string; started_at: string; finished_at: string;
};

export type JobAnalysisRow = {
  id: string;
  title: string;
  summary: string;
  payload: string;
};

export type FitAnalysis = {
  basicInfo: {
    name: string;
    email: string;
    phone: string;
    experienceYears: number | null;
    currentTitle: string;
    education: string;
    location: string;
  };
  conclusion: "较匹配" | "部分匹配" | "信息不足";
  summary: string;
  strengths: Array<{ point: string; evidence: string }>;
  gaps: Array<{ point: string; evidenceNeeded: string }>;
  risks: Array<{ point: string; reason: string; verification: string }>;
  projectHighlights: Array<{ project: string; value: string; evidence: string }>;
  swot: { strengths: string[]; weaknesses: string[]; opportunities: string[]; threats: string[] };
  missingEvidence: string[];
};

export type FeishuAttachment = { id: string; filename: string; contentType: string; isInline: boolean };
