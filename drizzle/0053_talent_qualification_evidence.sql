-- References only: originals remain owned by qualification, never copied into answers.
CREATE TABLE talent_qualification_evidence_sets (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), task_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0), employee_id TEXT NOT NULL,
 employee_version INTEGER NOT NULL CHECK(employee_version>0), binding_version INTEGER NOT NULL CHECK(binding_version>0),
 qualification_json TEXT NOT NULL CHECK(json_valid(qualification_json)), created_by TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(account_group_id,task_id,version),
 FOREIGN KEY(account_group_id,task_id) REFERENCES talent_values_tasks(account_group_id,id)
);
--> statement-breakpoint
CREATE TABLE talent_qualification_evidence_refs (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id), id TEXT NOT NULL,
 task_id TEXT NOT NULL, set_version INTEGER NOT NULL, case_id TEXT NOT NULL, case_version INTEGER NOT NULL CHECK(case_version>0),
 material_id TEXT NOT NULL, fingerprint TEXT NOT NULL, object_key TEXT NOT NULL, object_etag TEXT NOT NULL, object_version TEXT NOT NULL,
 PRIMARY KEY(account_group_id,id), UNIQUE(account_group_id,task_id,set_version,case_id,material_id),
 FOREIGN KEY(account_group_id,task_id,set_version) REFERENCES talent_qualification_evidence_sets(account_group_id,task_id,version)
);
--> statement-breakpoint
CREATE TRIGGER talent_qualification_set_immutable BEFORE UPDATE ON talent_qualification_evidence_sets
 BEGIN SELECT RAISE(ABORT,'TALENT_QUALIFICATION_SET_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER talent_qualification_ref_immutable BEFORE UPDATE ON talent_qualification_evidence_refs
 BEGIN SELECT RAISE(ABORT,'TALENT_QUALIFICATION_REF_IMMUTABLE'); END;
