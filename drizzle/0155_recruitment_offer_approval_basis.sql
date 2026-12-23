ALTER TABLE recruitment_offer_deliveries ADD COLUMN approval_basis TEXT NOT NULL DEFAULT 'platform_owner'
  CHECK(approval_basis IN('platform_owner','feishu_final_document'));
--> statement-breakpoint
ALTER TABLE recruitment_offer_deliveries ADD COLUMN approval_proof_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(approval_proof_json));
--> statement-breakpoint
CREATE TRIGGER recruitment_offer_approval_basis_frozen BEFORE UPDATE OF approval_basis,approval_proof_json ON recruitment_offer_deliveries
BEGIN SELECT RAISE(ABORT,'OFFER_APPROVAL_BASIS_IMMUTABLE'); END;
