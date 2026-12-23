CREATE TABLE forge_ai_input_chunks (
 account_group_id TEXT NOT NULL REFERENCES account_groups(id),
 run_store TEXT NOT NULL CHECK(run_store IN ('generic','recruitment')),
 run_id TEXT NOT NULL, text_id INTEGER NOT NULL CHECK(text_id>=0),
 chunk_index INTEGER NOT NULL CHECK(chunk_index>=0), content_json TEXT NOT NULL,
 PRIMARY KEY(account_group_id,run_store,run_id,text_id,chunk_index)
);

--> statement-breakpoint
CREATE TRIGGER deletion_revision_forge_ai_input_chunks_insert AFTER INSERT ON forge_ai_input_chunks BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_forge_ai_input_chunks_insert BEFORE INSERT ON forge_ai_input_chunks WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_ai_input_chunks_insert BEFORE INSERT ON forge_ai_input_chunks WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_forge_ai_input_chunks_update AFTER UPDATE ON forge_ai_input_chunks BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(NEW.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER deletion_fence_forge_ai_input_chunks_update BEFORE UPDATE ON forge_ai_input_chunks WHEN EXISTS(SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=NEW.account_group_id OR target_group_id=OLD.account_group_id) BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_FROZEN'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_reference_forge_ai_input_chunks_update BEFORE UPDATE ON forge_ai_input_chunks WHEN 0 BEGIN SELECT RAISE(ABORT,'ENTERPRISE_DELETION_OBJECT_LOCKED'); END;
--> statement-breakpoint
CREATE TRIGGER deletion_revision_forge_ai_input_chunks_delete AFTER DELETE ON forge_ai_input_chunks BEGIN INSERT INTO account_group_data_revisions(target_group_id,revision) VALUES(OLD.account_group_id,1) ON CONFLICT(target_group_id) DO UPDATE SET revision=revision+1; END;
--> statement-breakpoint
CREATE TRIGGER ai_input_chunks_parent_insert BEFORE INSERT ON forge_ai_input_chunks WHEN (NEW.run_store='generic' AND NOT EXISTS(SELECT 1 FROM forge_ai_runs WHERE account_group_id=NEW.account_group_id AND id=NEW.run_id)) OR (NEW.run_store='recruitment' AND NOT EXISTS(SELECT 1 FROM recruitment_ai_analysis_runs WHERE account_group_id=NEW.account_group_id AND id=NEW.run_id)) BEGIN SELECT RAISE(ABORT,'AI_INPUT_PARENT_MISSING'); END;
--> statement-breakpoint
CREATE TRIGGER ai_input_chunks_immutable BEFORE UPDATE ON forge_ai_input_chunks BEGIN SELECT RAISE(ABORT,'AI_INPUT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER ai_input_chunks_generic_delete AFTER DELETE ON forge_ai_runs BEGIN DELETE FROM forge_ai_input_chunks WHERE account_group_id=OLD.account_group_id AND run_store='generic' AND run_id=OLD.id; END;
--> statement-breakpoint
CREATE TRIGGER ai_input_chunks_recruitment_delete AFTER DELETE ON recruitment_ai_analysis_runs BEGIN DELETE FROM forge_ai_input_chunks WHERE account_group_id=OLD.account_group_id AND run_store='recruitment' AND run_id=OLD.id; END;
