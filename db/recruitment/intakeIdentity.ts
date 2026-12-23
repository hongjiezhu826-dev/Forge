export type IntakeIdentity = {
  name?: string;
  phone?: string;
  email?: string;
  birthDate?: string;
  idNumber?: string;
  resumeSha256?: string;
};
export type IntakeIdentityCandidate = {
  id: string;
  name: string;
  phone: string;
  email: string;
  profile_payload: string;
  version: number;
  status?: string;
  resumeSha256?: string;
  resumeHashes?: string[];
};
export type IntakeRegistration = IntakeIdentity & { positionTitle?: string; filledAt?: string };
export type IntakePositionTask = {
  sourceCandidateId: string; positionTitle: string; requestedPositionId?: string; status: string;
};
type IntakeCandidateProfile = Record<string, unknown> & {
  externalRegistration?: IntakeRegistration;
  externalRegistrationHistory?: { registration: IntakeRegistration }[];
  intakePositionTasks?: IntakePositionTask[];
  intakeReview?: { status?: string; positionStatus?: string; identityStatus?: string; positionId?: string };
  libraryEntrySource?: string;
  source?: string;
};
export type IntakeIdentityResult = {kind: 'new' | 'review'} | {kind: 'match'; candidateId: string};
export type IntakeIdentityEvidence = {
  candidateId: string;
  sameName: boolean;
  samePhone: boolean;
  sameEmail: boolean;
  sameId: boolean;
  sameBirthDate: boolean;
  sameResume: boolean;
  conflict: boolean;
  related: boolean;
  strong: boolean;
};

export function normalizeIdentityText(value?: string) {
  return (value || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, '');
}
const normalize = normalizeIdentityText;
export const normalizeIntakePositionTitle = normalize;

export function personalPhone(value?: string) {
  const digits = normalize(value).replace(/[()\-.+]/g, '').replace(/^(?:0086|86)(?=1\d{10}$)/, '');
  return /^1[3-9]\d{9}$/.test(digits) ? digits : '';
}

export function personalEmail(value?: string) {
  const address = (value || '').normalize('NFKC').trim().toLowerCase();
  const relay = /@(.*\.)?(zhipin|liepin|51job|zhaopin|indeed)\./;
  const shared = /^(hr|jobs?|recruit(ment|ing)?|careers?|noreply|no-reply|admin|info|service|support)@/;
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address) && !relay.test(address) && !shared.test(address) ? address : '';
}

export function credential(value?: string) {
  const normalized = normalize(value).replace(/-/g, '');
  return /^(?=.*\d)[a-z\d]{8,32}$/.test(normalized) && !/^([a-z\d])\1+$/.test(normalized) ? normalized : '';
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function readIntakeCandidateProfile(serialized: string): IntakeCandidateProfile | null {
  try {
    const profile: unknown = JSON.parse(serialized || '{}');
    return record(profile) ? profile : null;
  } catch {
    return null;
  }
}

export function identityRecords(serialized: string): Record<string, unknown>[] {
  const profile = readIntakeCandidateProfile(serialized);
  if (!profile) return [];
  const history = Array.isArray(profile.externalRegistrationHistory) ? profile.externalRegistrationHistory : [];
  const entries: unknown[] = [profile, profile.externalRegistration, ...history.filter(record).map(entry => entry.registration)];
  return entries.filter(record);
}

export function intakeIdentityEvidence(input: IntakeIdentity, candidate: IntakeIdentityCandidate): IntakeIdentityEvidence {
  const records = identityRecords(candidate.profile_payload);
  const values = (key: string, format: (value?: string) => string) =>
    records.map(row => format(typeof row[key] === 'string' ? row[key] : undefined)).filter(Boolean);
  const name = normalize(input.name);
  const phone = personalPhone(input.phone);
  const email = personalEmail(input.email);
  const id = credential(input.idNumber);
  const birthDate = normalize(input.birthDate);
  const dates = values('birthDate', normalize);
  const ids = values('idNumber', credential);
  const sameName = !!name && name === normalize(candidate.name);
  const samePhone = !!phone && [personalPhone(candidate.phone), ...values('phone', personalPhone)].includes(phone);
  const sameEmail = !!email && [personalEmail(candidate.email), ...values('email', personalEmail)].includes(email);
  const sameId = !!id && ids.includes(id);
  const sameBirthDate = !!birthDate && dates.includes(birthDate);
  const sameResume = !!input.resumeSha256 && (candidate.resumeHashes || [candidate.resumeSha256]).includes(input.resumeSha256);
  const conflict = (!!birthDate && dates.some(date => date !== birthDate)) || (!!id && ids.some(existing => existing !== id));
  const related = sameName || samePhone || sameEmail || sameId;
  const canReceive = records.length > 0 && (!candidate.status || candidate.status === 'active');
  const strong = canReceive && sameName && !conflict && (samePhone || sameEmail || sameId || (sameBirthDate && sameResume));
  return {candidateId: candidate.id, sameName, samePhone, sameEmail, sameId, sameBirthDate, sameResume, conflict, related, strong};
}

export function matchIntakeIdentity(input: IntakeIdentity, candidates: IntakeIdentityCandidate[]): IntakeIdentityResult {
  const related = candidates.map(candidate => intakeIdentityEvidence(input, candidate)).filter(e => e.related);
  const strong = related.filter(e => e.strong);
  if (strong.length === 1) {
    const [match] = strong;
    // Another homonym can be ruled out only by contradictory identity evidence
    // and only if none of the incoming personal identifiers also belong to it.
    const unresolved = related.some(e => e.candidateId !== match.candidateId && (!e.conflict || e.samePhone || e.sameEmail || e.sameId));
    if (!unresolved) return {kind: 'match', candidateId: match.candidateId};
  }
  return {kind: related.length ? 'review' : 'new'};
}
