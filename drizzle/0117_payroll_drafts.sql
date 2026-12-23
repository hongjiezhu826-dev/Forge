CREATE TABLE compensation_payroll_drafts (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL, family_id TEXT NOT NULL,
 parent_id TEXT NOT NULL DEFAULT '', request_key TEXT NOT NULL, request_hash TEXT NOT NULL,
 title TEXT NOT NULL, month TEXT NOT NULL, payment_month TEXT NOT NULL,
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)), changes_json TEXT NOT NULL CHECK(json_valid(changes_json)),
 created_by TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,created_by,request_key)
);
CREATE UNIQUE INDEX compensation_payroll_one_successor ON compensation_payroll_drafts(account_group_id,parent_id) WHERE parent_id<>'';
CREATE INDEX compensation_payroll_history ON compensation_payroll_drafts(account_group_id,created_at,id);
CREATE TABLE compensation_payroll_sources (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL,
 month TEXT NOT NULL, snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 created_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(account_group_id,id)
);
