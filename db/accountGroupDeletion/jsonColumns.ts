/** Reviewed persisted JSON columns through 0057. Empty arrays explicitly classify prose-only tables.
 * Parse only these database columns; nested strings remain prose unless a domain explicitly declares otherwise.
 * New tenant tables must receive an entry before deletion inventory accepts their schema.
 */
export const DELETION_JSON_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  employee_development_actions: [],
  employee_development_plans: [],
  tm_succession_assignments: [],
  talent_nine_box_assessments: ["performance_evidence_json", "potential_evidence_json", "calibration_history_json"],
  employee_skill_assessments: [],
  role_skills: [],
  role_target_companies: [],
  shared_external_contacts: [],
  shared_target_companies: ["aliases_json", "research_cache_json"],
  candidate_work_experiences: [],
  talent_contact_policies: [],
  hr_bot_leave_balance_rows: ["balances_json"],
  hr_bot_leave_balance_snapshots: [],
  hr_evidence_links: [],
  probation_intake_queue: [],
  recruitment_hire_outcomes: ["interviewer_usernames_json"],
  person_lifecycle_links: [],
  role_standard_criteria: [],
  role_standard_levels: [],
  role_standards: ["attachments_json"],
  role_jd_versions: [],
  recruitment_candidate_identity_keys: [],
  tenant_integration_mappings: [], // Configuration stores integration identifiers and options.
  org_unit_external_links: [],
  tm_sourcing_record_events: [],
  tm_roles: [], tm_handoffs: [], tm_role_members: [], tm_role_positions: [], tm_role_versions: ["snapshot_json"], tm_commands: [],
  tm_review_entries: ["payload"], tm_review_periods: ["document"], tm_companies: [], tm_leads: [], tm_followups: [], tm_transfers: [], tm_contact_blocks: [], tm_referral_contacts: [], tm_company_contacts: [],
  "weekly_report_plans": ["recipients_json"], "weekly_reports": ["answers_json"], "weekly_report_deliveries": [],
  "probation_bot_deliveries": [],
  "probation_files": [], "probation_requests": ["result_json"], "probation_tasks": [], "probation_cases": ["record_json"],
  "probation_bot_bindings": [],
  "probation_roster_candidates": ["aliases_json"], "probation_roster_links": [],
  "probation_org_accounts": [], "probation_org_people": ["department_ids_json"],
  "probation_org_departments": [], "probation_org_state": [],
  "administration_preferences": [], "administration_supply_identities": [],
  "administration_warehouses": ["field_mapping_json"],
  "administration_item_registrations": ["item_json", "destination_json"],
  "administration_warehouse_adjustments": ["destination_json"],
  "administration_safety_policies": [],
  "administration_safety_changes": ["request_json"],
  "administration_stocktake_cancellations": [],
  "administration_fulfillment_notices": ["destination_json"],
  "administration_purchase_requests": ["request_json", "destination_json"],
  "administration_purchase_submissions": [],
  "administration_purchase_decisions": ["destination_json"],
  "administration_cleanup_operations": ["boundaries_json"],
  "administration_monthly_limits": ["request_json"],
  "administration_stocktakes": ["request_json", "submit_request_json"],
  "administration_stocktake_lines": [],
  "administration_stock_alerts": ["destination_json"],
  "administration_rejection_lines": [],
  "administration_rejections": ["destination_json"],
  "administration_settings": [],
  "administration_request_batches": ["request_json"],
  "administration_request_batch_lines": [],
  "administration_request_visibility": ["request_json"],
  "administration_items": ["translations_json"],
  "administration_requests": ["translations_json"],
  "administration_deliveries": ["destination_json"],
  "administration_acknowledgments": ["destination_json"],
  "administration_stock_movements": ["destination_json", "request_json"],
  "hr_bot_review_events": [],
  "hr_bot_logs": [], // source_titles_json contains plain titles, never file references.
  "recruitment_recommendation_files": [],
  "recruitment_recommendations": ["sender_scope_json", "snapshot_json"],
  "recruitment_recommendation_deliveries": [],
  "recruitment_interview_preparations": ["input_json", "actor_json"],
  "recruitment_interview_calendar": [],
  "recruitment_background_checks": ["issuer_scope_json"],
  "recruitment_offer_deliveries": ["issuer_scope_json", "source_json", "manual_json", "values_json", "paragraphs_json", "mail_snapshot_json", "owner_scope_json"],
  "recruitment_intake_invites": ["issuer_scope_json"],
  "forge_ai_input_chunks": [],
  "project_stakeholder_interviews": ["proposal_json"],
  "project_stakeholder_snapshots": ["points_json"],
  "project_stakeholder_assist_usage": [],
  "project_comments": ["mentions_json"],
  "project_collaboration_settings": ["days_json"],
  "project_subscriptions": [],
  "project_collaboration_events": [],
  "project_stakeholder_plans": [],
  "project_stakeholder_tasks": [],
  "project_stakeholder_alerts": [],
  "project_stakeholder_goals": [],
  "project_stakeholder_strategies": ["snapshot_json","result_json"],
  "project_stakeholder_strategy_attempts": ["input_json"],
  "project_stakeholder_strategy_invocations": [],
  "project_stakeholders": [],
  "project_review_meetings": ["attendees","todos"],
  "project_review_meeting_files": [],
  "project_stakeholder_score_history": [],
  "project_stakeholder_contacts": [],
  "project_stakeholder_settings": [],
  "project_stakeholder_requests": ["result_json"],
  "project_deliverable_comparisons": ["snapshot_json"],
  "project_deliverable_comparison_attempts": ["input_json"],
  "project_acceptance_checks": ["evidence_json"],
  "project_acceptance_check_events": [],
  "project_deliverable_groups": [],
  "project_deliverable_group_versions": [],
  "project_acceptance_comments": [],
  "project_acceptance_note_imports": ["source_snapshot"],
  "project_acceptance_checklists": ["standard_snapshot", "items_json"],
  "project_acceptance_checklist_events": ["snapshot"],
  "project_deliverable_lens_requests": ["result_json"],
  "performance_updates": ["values_json"],
  "performance_coaching": ["topics_json"],
  "performance_feedback": [],
  "performance_action_links": [],
  "performance_files": [],
  "performance_progress": [],
  "performance_goals": [],
  "performance_goal_metrics": [],
  "performance_goal_revisions": ["snapshot_json"],
  "performance_commands": ["command_json", "result_json"],
  "performance_grants": [],
  "compensation_payroll_sources": ["snapshot_json"],
  "compensation_payroll_drafts": ["snapshot_json", "changes_json"],
  "compensation_analysis_runs_v2": [
    "primary_file_ids",
    "correction_file_ids",
    "input_summary",
    "result_payload",
    "skill_receipt"
  ],
  "compensation_intelligence_files": [],
  "compensation_models": [
    "parameters"
  ],
  "compensation_runs": [
    "input_snapshot",
    "result_snapshot"
  ],
  "employee_audit_events": [
    "before_snapshot",
    "after_snapshot"
  ],
  "employee_change_requests": [
    "patch_payload"
  ],
  "employee_hrbp_scopes": [],
  "employee_archive_roster_members": [],
  "employee_archive_roster_sources": [],
  "employee_manager_scopes": [],
  "employee_records": [
    "qualification_history_payload",
    "qualification_materials_payload",
    "idp_plan_payload",
    "performance_history_payload",
    "talent_review_payload"
  ],
  "file_storage_compensations": [],
  "forge_action_items": [
    "metadata"
  ],
  "forge_activity_events": [],
  "forge_activity_tombstones": [],
  "forge_ai_apply_receipts": [
    "before_snapshot",
    "planned_snapshot",
    "after_snapshot",
    "execution_scope"
  ],
  "forge_ai_run_events": [
    "payload"
  ],
  "forge_ai_runs": [
    "input_snapshot",
    "execution_scope",
    "output_snapshot"
  ],
  "forge_approval_decision_claims": [
    "result_metadata"
  ],
  "forge_approvals": [
    "snapshot_before",
    "snapshot_after"
  ],
  "forge_automation_rules": [
    "action_config"
  ],
  "forge_automation_runs": [
    "input_snapshot",
    "output_snapshot"
  ],
  "forge_continuity_sessions": [
    "payload"
  ],
  "forge_cycle_occurrence_keys": [],
  "forge_cycles": [
    "payload"
  ],
  "forge_entity_revisions": [
    "snapshot"
  ],
  "forge_event_deliveries": [],
  "forge_event_outbox": [
    "payload"
  ],
  "forge_files": [
    "tags"
  ],
  "forge_import_batches": [
    "mapping",
    "preview",
    "validation_summary",
    "error_report"
  ],
  "forge_import_idempotency": [],
  "forge_messages": [
    "metadata"
  ],
  "forge_organization_options": [],
  "forge_performance_metrics": [],
  "forge_projects": [
    "payload"
  ],
  "forge_purge_jobs": [
    "payload"
  ],
  "forge_relations": [],
  "forge_runtime_state": [],
  "forge_saved_views": [
    "query"
  ],
  "forge_search_documents": [],
  "forge_templates": [
    "payload"
  ],
  "forge_user_summaries": [],
  "forge_workspace_members": [],
  "forge_workspaces": [],
  "job_grade_frameworks": [
    "source_file_ids",
    "bands_payload",
    "model_payload"
  ],
  "knowledge_candidates": [
    "tags",
    "source_locations"
  ],
  "knowledge_comments": [],
  "knowledge_item_tombstones": [],
  "knowledge_items": [
    "tags"
  ],
  "knowledge_revisions": [
    "snapshot"
  ],
  "knowledge_usage_events": [],
  "mascot_conversation_turns": [],
  "mascot_user_language_profiles": [
    "profile_json"
  ],
  "message_attachments": [],
  "project_deliverables": [
    "ai_review"
  ],
  "project_feedback": [],
  "project_hubs": [
    "payload"
  ],
  "project_members": [],
  "project_notifications": [],
  "feishu_bindings": [],
  "feishu_oauth_states": [],
  "feishu_notification_outbox": [],
  "feishu_group_outbox": [],
  "feishu_calendar": [],
  "feishu_calendar_events": [],
  "feishu_project_webhooks": [],
  "feishu_chat_projects": [],
  "feishu_result_outbox": ["card_json"],
  "feishu_inbound_work": ["actor_scope_json", "payload_json"],
  "feishu_feature_policy": ["allowed_user_ids", "allowed_project_ids"],
  "feishu_assistant_requests": ["query", "source_refs", "background_refs"],
  "feishu_task_links": ["create_payload", "observed_payload"],
  "feishu_task_status_candidates": [],
  "feishu_task_dispatch": [],
  "feishu_document_grants": [],
  "feishu_document_oauth_states": [],
  "project_meeting_sources": ["snapshot_json"],
  "project_meeting_extractions": ["input_json", "background_refs"],
  "project_meeting_action_drafts": ["draft_json"],
  "project_meeting_action_links": [],
  "project_meeting_action_receipts": ["input_json", "result_json"],
  "recruitment_offer_approval_policy": [],
  "recruitment_offer_drafts": ["terms_json"],
  "recruitment_offer_approval_links": ["snapshot_json"],
  "qualification_material_uploads": [],
  "qualification_review_assignments": [
    "review_payload"
  ],
  "qualification_review_audit_events": [
    "detail"
  ],
  "qualification_review_cases": [
    "employee_snapshot",
    "standard_snapshot",
    "ai_pre_review_snapshot"
  ],
  "qualification_reviewer_pool": [
    "expertise_tags"
  ],
  "qualification_workspaces": [
    "payload"
  ],
  "recruitment_ai_analysis_runs": [
    "input_snapshot",
    "output_snapshot",
    "execution_scope"
  ],
  "recruitment_applications": [],
  "recruitment_assignments": [],
  "recruitment_audit_events": [
    "before_snapshot",
    "after_snapshot",
    "metadata"
  ],
  "recruitment_candidate_archives": [],
  "recruitment_candidates": [
    "profile_payload"
  ],
  "recruitment_decisions": [
    "evidence_payload",
    "ai_run_ids"
  ],
  "recruitment_documents": [
    "proposed_fields",
    "confirmed_fields"
  ],
  "recruitment_extraction_runs": [
    "proposed_fields"
  ],
  "recruitment_interview_feedback": [
    "evidence_payload"
  ],
  "recruitment_interviews": [
    "interviewer_usernames",
    "rubric_snapshot"
  ],
  "recruitment_job_profile_versions": [
    "payload"
  ],
  "recruitment_legacy_id_map": [
    "relationship_snapshot"
  ],
  "recruitment_library_records": [
    "linked_job_ids",
    "payload"
  ],
  "recruitment_mail_analyses": [
    "analysis_payload"
  ],
  "recruitment_mail_connections": [
    "execution_scope"
  ],
  "recruitment_mail_inbox": [
    "linked_job_ids",
    "suggested_job_ids",
    "duplicate_talent_ids"
  ],
  "recruitment_mail_runs": [],
  "recruitment_memberships": [],
  "recruitment_migration_runs": [],
  "recruitment_openings": [
    "channels"
  ],
  "recruitment_participants": [],
  "recruitment_position_requisitions": [],
  "recruitment_positions": [
    "profile_payload"
  ],
  "recruitment_recycle_items": [
    "snapshot_payload"
  ],
  "recruitment_requisitions": [
    "job_profile_payload"
  ],
  "recruitment_stage_events": [],
  "employee_account_bindings": [],
  "account_group_memberships": [],
  "assessment_directory_invitations": ["identity_json"],
  "personal_potential_assessments": ["answers_json", "report_json", "practice_json"],
  "potential_ceiling_assessments": ["answers_json", "report_json"],
  "potential_combined_assessments": ["report_json"],
  "performance_rules": ["grades_json","weights_json","anchors_json","schedule_json"],
  "performance_cycles": ["rule_snapshot_json","participant_snapshot_json"],
  "performance_reviews": ["employee_snapshot_json","organization_snapshot_json","manager_snapshot_json","rule_snapshot_json","goals_snapshot_json"],
  "performance_review_items": ["evidence_json"],
  "performance_review_revisions": ["snapshot_json"],
  "performance_360_invitations": [],
  "performance_360_responses": ["response_json"],
  "performance_calibrations": [],
  "performance_results": ["result_snapshot_json"],
  "performance_applications": ["payload_json"],
  "performance_application_events": ["payload_json"],
  "performance_surveys": ["questions_json","participant_snapshot_json"],
  "performance_survey_responses": ["answers_json"],
  "performance_ai_drafts": ["input_refs_json","user_input_json"],
  "performance_analyses": ["source_refs_json","result_json"],
  "performance_organization_cycles": ["rule_snapshot_json"],
  "performance_organization_reviews": ["organization_snapshot_json","reviewer_snapshot_json","rule_snapshot_json","goals_snapshot_json"],
  "performance_organization_review_items": ["goal_snapshot_json","progress_snapshot_json","evidence_json"],
  "performance_organization_review_revisions": ["snapshot_json"],
  "performance_organization_results": ["result_snapshot_json"],
  "account_group_audit_events": [
    "before_snapshot",
    "after_snapshot"
  ]
};

