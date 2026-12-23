-- Existing quantities stay unknown until an administrator counts them.
ALTER TABLE administration_items ADD COLUMN stock_quantity INTEGER
 CHECK(stock_quantity IS NULL OR (typeof(stock_quantity)='integer' AND stock_quantity BETWEEN 0 AND 99999999));
--> statement-breakpoint
ALTER TABLE administration_items ADD COLUMN stock_version INTEGER NOT NULL DEFAULT 1
 CHECK(typeof(stock_version)='integer' AND stock_version>=1);
--> statement-breakpoint
-- AFTER INSERT runs only for new requests, never an ON CONFLICT replay.
-- The request, stock deduction and delivery tasks share the same D1 transaction.
CREATE TRIGGER administration_request_deduct_stock AFTER INSERT ON administration_requests
BEGIN
 UPDATE administration_items
 SET stock_quantity=stock_quantity-NEW.quantity,stock_version=stock_version+1,
     updated_at=NEW.created_at,updated_by=NEW.requester_username
 WHERE account_group_id=NEW.account_group_id AND id=NEW.item_id
   AND enabled=1 AND version=NEW.item_version AND stock_quantity>=NEW.quantity;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'SUPPLY_STOCK_UNAVAILABLE') END;
END;
