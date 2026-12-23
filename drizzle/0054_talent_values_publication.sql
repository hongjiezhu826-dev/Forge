-- Human publication is separate from the manager's immutable submitted answers.
-- Empty storage only; no employee, rating or model is seeded.
CREATE TABLE talent_values_publications (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 task_version INTEGER NOT NULL CHECK(task_version>1),
 manager_revision INTEGER NOT NULL CHECK(manager_revision>1),
 evidence_set_version INTEGER NOT NULL DEFAULT 0 CHECK(evidence_set_version>=0),
 summary_json TEXT NOT NULL CHECK(json_valid(summary_json)),
 facts TEXT NOT NULL DEFAULT '',
 judgment TEXT NOT NULL DEFAULT '',
 unverified TEXT NOT NULL DEFAULT '',
 published_by TEXT NOT NULL,
 published_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,task_id,version),
 UNIQUE(account_group_id,task_id,task_version),
 FOREIGN KEY(account_group_id,task_id) REFERENCES talent_values_tasks(account_group_id,id),
 FOREIGN KEY(account_group_id,task_id,manager_revision) REFERENCES talent_values_revisions(account_group_id,task_id,version)
);
--> statement-breakpoint
CREATE TABLE talent_values_reviews (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 task_version INTEGER NOT NULL CHECK(task_version>1),
 action TEXT NOT NULL CHECK(action IN ('return','reopen','publish')),
 reason TEXT NOT NULL DEFAULT '',
 actor_user_id TEXT NOT NULL,
 created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id),
 UNIQUE(account_group_id,task_id,task_version),
 FOREIGN KEY(account_group_id,task_id) REFERENCES talent_values_tasks(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE talent_values_review_requests (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 id TEXT NOT NULL,
 publication_id TEXT NOT NULL,
 task_id TEXT NOT NULL,
 subject_user_id TEXT NOT NULL,
 content TEXT NOT NULL CHECK(length(trim(content))>0),
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 response TEXT NOT NULL DEFAULT '',
 resolved_by TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL,
 resolved_at TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(account_group_id,id),
 FOREIGN KEY(account_group_id,publication_id) REFERENCES talent_values_publications(account_group_id,id),
 FOREIGN KEY(account_group_id,task_id) REFERENCES talent_values_tasks(account_group_id,id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX talent_values_one_open_review ON talent_values_review_requests(account_group_id,task_id) WHERE status='open';
--> statement-breakpoint
CREATE TRIGGER talent_values_publication_immutable BEFORE UPDATE ON talent_values_publications
BEGIN SELECT RAISE(ABORT,'TALENT_PUBLICATION_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER talent_values_review_immutable BEFORE UPDATE ON talent_values_reviews
BEGIN SELECT RAISE(ABORT,'TALENT_REVIEW_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER talent_values_review_request_context_immutable BEFORE UPDATE OF account_group_id,id,publication_id,task_id,subject_user_id,content,created_at ON talent_values_review_requests
WHEN NEW.account_group_id<>OLD.account_group_id OR NEW.id<>OLD.id OR NEW.publication_id<>OLD.publication_id
 OR NEW.task_id<>OLD.task_id OR NEW.subject_user_id<>OLD.subject_user_id OR NEW.content<>OLD.content OR NEW.created_at<>OLD.created_at
BEGIN SELECT RAISE(ABORT,'TALENT_REVIEW_REQUEST_IMMUTABLE'); END;
