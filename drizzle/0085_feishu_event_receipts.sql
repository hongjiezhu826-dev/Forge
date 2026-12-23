-- Platform-scoped event dedup receipts for Feishu event subscription callbacks.
CREATE TABLE feishu_event_receipts(id TEXT PRIMARY KEY,created_at TEXT NOT NULL);
