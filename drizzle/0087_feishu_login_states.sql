-- Platform-scoped one-time login states for Feishu QR sign-in.
CREATE TABLE feishu_login_states(id TEXT PRIMARY KEY,cookie_hash TEXT NOT NULL,consumed INTEGER NOT NULL DEFAULT 0,expires_at TEXT NOT NULL);
