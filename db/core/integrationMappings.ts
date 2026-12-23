import { hasCapability } from '../../app/auth/capabilities';
import { expectedHttpError } from '../../lib/server/httpErrors';
import { DEFAULT_FEISHU_OFFER_WIDGETS, integrationKeySchema, parseStoredFeishuMapping, validateFeishuMapping,
  type FeishuOfferWidgetMap, type IntegrationKey } from '../../lib/validation/runtimeSchemas';
import type { TenantScope } from '../accountGroupTypes';
import { runTenantTransaction, tenantTransactionCheck } from '../tenantTransactions';

export { DEFAULT_FEISHU_OFFER_WIDGETS, type FeishuOfferWidgetMap, type IntegrationKey };
type StoredMapping = { configVersion: number; json: string; updatedBy: string; updatedAt: string };

export async function getIntegrationMapping(db: D1Database, groupId: string, key: IntegrationKey) {
  const row = await db.prepare(`SELECT config_version AS configVersion, mapping_json AS json,
    updated_by AS updatedBy, updated_at AS updatedAt FROM tenant_integration_mappings WHERE account_group_id=? AND integration_key=?`)
    .bind(groupId, key).first<StoredMapping>();
  const overrides = row ? parseStoredFeishuMapping(key, row.json) : {};
  return {
    key, configVersion: row?.configVersion ?? 0, updatedBy: row?.updatedBy ?? null, updatedAt: row?.updatedAt ?? null,
    mapping: key === 'feishu_offer_approval' ? { ...DEFAULT_FEISHU_OFFER_WIDGETS, ...overrides } : overrides,
  };
}

export async function resolveFeishuOfferWidgetMap(db: D1Database, accountGroupId: string): Promise<FeishuOfferWidgetMap> {
  const { mapping } = await getIntegrationMapping(db, accountGroupId, 'feishu_offer_approval');
  return mapping as FeishuOfferWidgetMap;
}

export async function saveIntegrationMapping(db: D1Database, scope: TenantScope, inputKey: unknown, mapping: unknown) {
  if (!hasCapability(scope.effectiveRole, 'tenant.integrations.configure')) throw expectedHttpError('access_denied');
  const parsed = integrationKeySchema.safeParse(inputKey);
  if (!parsed.success) throw expectedHttpError('invalid_request');
  const key = parsed.data;
  const values = validateFeishuMapping(key, mapping);
  const statement = db.prepare(`INSERT INTO tenant_integration_mappings
    (account_group_id,id,integration_key,config_version,mapping_json,updated_by,updated_at) VALUES(?,?,?,1,?,?,?)
    ON CONFLICT(account_group_id,integration_key) DO UPDATE SET config_version=config_version+1,
    mapping_json=excluded.mapping_json,updated_by=excluded.updated_by,updated_at=excluded.updated_at
    RETURNING config_version AS configVersion,updated_at AS updatedAt`)
    .bind(scope.accountGroupId, crypto.randomUUID(), key, JSON.stringify(values), scope.actorUsername, new Date().toISOString());
  const [saved] = await runTenantTransaction(db, scope, [statement, tenantTransactionCheck(db, 'changes()=1')]);
  return { key, ...(saved.results[0] as { configVersion: number; updatedAt: string }), updatedBy: scope.actorUsername,
    mapping: key === 'feishu_offer_approval' ? { ...DEFAULT_FEISHU_OFFER_WIDGETS, ...values } : values };
}
