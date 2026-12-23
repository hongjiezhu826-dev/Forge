-- Mail synchronization runs under the saved actor and enterprise, never a global system identity.
ALTER TABLE recruitment_mail_connections ADD COLUMN execution_scope TEXT NOT NULL DEFAULT '';
UPDATE recruitment_mail_connections SET execution_scope=(
  SELECT json_object('accountGroupId',g.id,'accountGroupCode',g.code,'accountGroupName',g.name,
    'accountGroupStatus','active','actorUserId',u.id,'actorUsername',u.username,'actorTokenVersion',u.token_version,
    'membershipVersion',CASE WHEN u.platform_role='platform_owner' THEN NULL ELSE m.version END,
    'effectiveRole',CASE WHEN u.platform_role='platform_owner' THEN 'owner' ELSE m.role END,'platformRole',u.platform_role)
  FROM forge_users u JOIN account_groups g ON g.id=recruitment_mail_connections.account_group_id AND g.status='active'
  LEFT JOIN account_group_memberships m ON m.user_id=u.id AND m.account_group_id=g.id AND m.status='active'
  WHERE lower(u.username)=lower(recruitment_mail_connections.owner_username) AND u.status='active'
    AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements x WHERE x.user_id=u.id AND x.resolved_at='')
    AND (u.platform_role='platform_owner' OR m.role NOT IN ('visitor','department_manager'))
  LIMIT 1
) WHERE account_group_id='ag_example' AND EXISTS(
  SELECT 1 FROM forge_users u WHERE lower(u.username)=lower(recruitment_mail_connections.owner_username) AND u.status='active'
    AND NOT EXISTS(SELECT 1 FROM forge_credential_reset_requirements x WHERE x.user_id=u.id AND x.resolved_at='')
    AND (u.platform_role='platform_owner' OR EXISTS(SELECT 1 FROM account_group_memberships m
      WHERE m.user_id=u.id AND m.account_group_id=recruitment_mail_connections.account_group_id AND m.status='active' AND m.role NOT IN ('visitor','department_manager')))
);
CREATE UNIQUE INDEX recruitment_mail_connection_tenant_owner_idx ON recruitment_mail_connections(account_group_id,owner_username COLLATE NOCASE);
CREATE UNIQUE INDEX recruitment_mail_connection_tenant_id_idx ON recruitment_mail_connections(account_group_id,id);

-- Expand scoped conflict targets before removing legacy global uniqueness.
CREATE UNIQUE INDEX IF NOT EXISTS employee_hrbp_scopes_tenant_business_key_idx ON employee_hrbp_scopes(account_group_id,username,center_id,department_id);
CREATE UNIQUE INDEX IF NOT EXISTS employee_manager_scopes_tenant_business_key_idx ON employee_manager_scopes(account_group_id,user_id,center_id,department_id);
CREATE UNIQUE INDEX IF NOT EXISTS forge_cycle_occurrence_keys_tenant_business_key_idx ON forge_cycle_occurrence_keys(account_group_id,cycle_id,occurrence_key);
CREATE UNIQUE INDEX IF NOT EXISTS forge_event_outbox_tenant_business_key_idx ON forge_event_outbox(account_group_id,event_id);
CREATE UNIQUE INDEX IF NOT EXISTS forge_purge_jobs_tenant_business_key_idx ON forge_purge_jobs(account_group_id,entity_type,entity_id);
CREATE UNIQUE INDEX IF NOT EXISTS qualification_review_assignments_tenant_business_key_idx ON qualification_review_assignments(account_group_id,case_id,reviewer_user_id);
CREATE UNIQUE INDEX IF NOT EXISTS qualification_reviewer_pool_tenant_business_key_idx ON qualification_reviewer_pool(account_group_id,reviewer_user_id);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_revisions_tenant_business_key_idx ON knowledge_revisions(account_group_id,knowledge_id,version);
CREATE UNIQUE INDEX IF NOT EXISTS forge_event_deliveries_tenant_business_key_idx ON forge_event_deliveries(account_group_id,event_id,consumer);
CREATE UNIQUE INDEX IF NOT EXISTS project_members_tenant_business_key_idx ON project_members(account_group_id,project_id,username);
CREATE UNIQUE INDEX IF NOT EXISTS mascot_user_language_profiles_tenant_business_key_idx ON mascot_user_language_profiles(account_group_id,owner_user_id);
CREATE UNIQUE INDEX IF NOT EXISTS forge_search_documents_tenant_business_key_idx ON forge_search_documents(account_group_id,doc_key);
CREATE UNIQUE INDEX IF NOT EXISTS forge_activity_tombstones_tenant_business_key_idx ON forge_activity_tombstones(account_group_id,activity_id);
CREATE UNIQUE INDEX IF NOT EXISTS forge_approval_decision_claims_tenant_business_key_idx ON forge_approval_decision_claims(account_group_id,approval_id);
