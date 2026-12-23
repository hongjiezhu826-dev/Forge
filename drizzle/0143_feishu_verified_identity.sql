ALTER TABLE feishu_bindings ADD COLUMN verified_binding_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE feishu_bindings ADD COLUMN verified_user_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE feishu_bindings ADD COLUMN verified_union_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
-- Pausing/resuming notifications rotates the delivery generation for the same OAuth
-- identity. Never transfer a proof when a binding changes app, owner or open ID.
CREATE TRIGGER feishu_verified_identity_preference AFTER UPDATE OF enabled ON feishu_bindings
WHEN NEW.id<>OLD.id AND OLD.verified_binding_id=OLD.id AND NEW.verified_binding_id=OLD.verified_binding_id
  AND NEW.account_group_id=OLD.account_group_id AND NEW.user_id=OLD.user_id
  AND NEW.app_id=OLD.app_id AND NEW.tenant_key=OLD.tenant_key AND NEW.open_id=OLD.open_id
BEGIN
  UPDATE feishu_bindings SET verified_binding_id=NEW.id WHERE account_group_id=NEW.account_group_id AND user_id=NEW.user_id;
END;
--> statement-breakpoint
CREATE TRIGGER probation_legacy_identity_disconnect AFTER DELETE ON feishu_bindings
BEGIN
  DELETE FROM probation_bot_bindings WHERE account_group_id=OLD.account_group_id AND user_id=OLD.user_id AND tenant_key=OLD.tenant_key;
END;
--> statement-breakpoint
CREATE TRIGGER probation_legacy_identity_replaced AFTER UPDATE OF enabled,open_id,app_id,tenant_key,user_id,account_group_id ON feishu_bindings
WHEN (OLD.enabled=1 AND NEW.enabled=0) OR OLD.open_id<>NEW.open_id OR OLD.app_id<>NEW.app_id OR OLD.tenant_key<>NEW.tenant_key
  OR OLD.user_id<>NEW.user_id OR OLD.account_group_id<>NEW.account_group_id
BEGIN
  DELETE FROM probation_bot_bindings WHERE account_group_id=OLD.account_group_id AND user_id=OLD.user_id AND tenant_key=OLD.tenant_key;
END;
