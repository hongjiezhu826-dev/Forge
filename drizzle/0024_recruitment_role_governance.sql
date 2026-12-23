-- Owner is the recruitment governance override and does not occupy an operational recruitment role.
-- Historical assignments remain for auditability but become inert because all authorization joins active memberships.
UPDATE recruitment_memberships
SET status = 'revoked', updated_at = CURRENT_TIMESTAMP
WHERE status = 'active'
  AND lower(username) IN (
    SELECT lower(username) FROM forge_users WHERE role = 'owner'
  );
