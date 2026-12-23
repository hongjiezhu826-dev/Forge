import { getRuntimeEnv } from '../../app/runtimeEnv';

export const internalBotAccountGroupPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{1,119}$/;
const serviceTokenPattern = /^[A-Za-z0-9_-]{64}$/;
const gatewayTokenPattern = /^[!-~]{32,4089}$/;
const domains = {
  shared: 'FORGE_INTERNAL_BOT',
  monitor: 'HR_BOT_MONITOR',
  agents: 'HR_BOT_AGENTS',
  supplies: 'HR_BOT_SUPPLIES',
  probation: 'HR_BOT_PROBATION',
  roster: 'HR_BOT_ROSTER_SNAPSHOT',
  leaveBalances: 'FORGE_LEAVE_BALANCE_SNAPSHOT',
} as const;

type Domain = keyof typeof domains;
type Capability = Exclude<Domain, 'shared'> | 'legacyLeaveBalances';
type Credential = { domain: Domain; token: string; accountGroupId: string };

function readGatewayCredentials(capability: Capability) {
  const credentials: Credential[] = [];
  const present = new Set<Domain>();
  const sharedGroup = getRuntimeEnv('FORGE_INTERNAL_BOT_ACCOUNT_GROUP_ID');
  for (const domain of Object.keys(domains) as Domain[]) {
    const prefix = domains[domain];
    const tokens = [getRuntimeEnv(prefix + '_TOKEN'), getRuntimeEnv(prefix + '_BACKUP_TOKEN')];
    if (tokens.some(Boolean)) present.add(domain);
    const accountGroupId = getRuntimeEnv(prefix + '_ACCOUNT_GROUP_ID') ||
      (domain === 'supplies' ? sharedGroup : undefined);
    if (!accountGroupId || !internalBotAccountGroupPattern.test(accountGroupId)) continue;
    const pattern = domain === 'supplies' || domain === 'probation' || domain === 'agents'
      ? serviceTokenPattern : gatewayTokenPattern;
    for (const token of tokens) {
      if (token && pattern.test(token)) credentials.push({ domain, token, accountGroupId });
    }
  }

  const accepted = new Set<Domain>(['shared', capability === 'legacyLeaveBalances' ? 'leaveBalances' : capability]);
  // Roster and the old leave-balance endpoint originally used the monitoring credential.
  if (capability === 'roster' || capability === 'legacyLeaveBalances') accepted.add('monitor');
  if (capability === 'agents' && !present.has('shared') && !present.has('agents')) accepted.add('supplies');
  return { credentials, eligible: credentials.filter(credential => accepted.has(credential.domain)) };
}

function hasConflictingTenant(credential: Credential, credentials: Credential[]) {
  return credentials.some(other => other.token === credential.token && other.accountGroupId !== credential.accountGroupId);
}

export function isInternalBotConfigured(capability: Capability, accountGroupId: string) {
  const { credentials, eligible } = readGatewayCredentials(capability);
  return eligible.some(credential => credential.accountGroupId === accountGroupId && !hasConflictingTenant(credential, credentials));
}

const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));

async function sameSecret(left: Uint8Array, value: string) {
  const right = await digest(value);
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left[index] ^ right[index];
  return difference === 0;
}

export async function authenticateInternalBot(
  request: Request,
  capability: Capability,
): Promise<{ accountGroupId: string } | { status: 401 | 503 }> {
  const { credentials, eligible } = readGatewayCredentials(capability);
  if (!eligible.length) return { status: 503 };
  const authorization = request.headers.get('authorization') ?? '';
  if (authorization.length > 4096 || !authorization.startsWith('Bearer ')) return { status: 401 };
  const received = await digest(authorization.slice(7));
  const matches = await Promise.all(eligible.map(credential => sameSecret(received, credential.token)));
  const match = eligible.find((_, index) => matches[index]);
  if (!match || hasConflictingTenant(match, credentials)) return { status: 401 };
  return { accountGroupId: match.accountGroupId };
}

export function internalBotAuthFailure(status: 401 | 503) {
  return Response.json({ error: status === 503 ? '日志接入尚未启用。' : '日志接入认证失败。' },
    { status, headers: { 'Cache-Control': 'no-store' } });
}
