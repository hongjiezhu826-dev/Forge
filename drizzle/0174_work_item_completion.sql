ALTER TABLE forge_action_items ADD COLUMN completed_at TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
-- Existing rows have no complete status history. Capture the server time of the
-- transition itself, leaving edits, repeated completions and restores untouched.
CREATE TRIGGER forge_action_item_completion AFTER UPDATE OF status ON forge_action_items
WHEN (OLD.status='completed')<>(NEW.status='completed')
BEGIN
  UPDATE forge_action_items SET completed_at=iif(NEW.status='completed',NEW.updated_at,'')
  WHERE account_group_id=NEW.account_group_id AND id=NEW.id;
END;
