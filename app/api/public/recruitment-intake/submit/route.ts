import { env } from 'cloudflare:workers';
import { NextRequest, NextResponse } from 'next/server';
import { MAX_INTAKE_RESUME_BYTES, MAX_INTAKE_PHOTO_BYTES, submitCandidateIntake } from '../../../../../db/recruitment/intake';
import { CandidateIntakeValidationError, intakeValidationReasonCode } from '../../../../../lib/recruitmentIntake/schema';
import { errorResponse, expectedHttpError, requestCorrelationId } from '../../../../../lib/server/httpErrors';
import { logServerEvent } from '../../../../../lib/server/safeLogger';
export const runtime = 'edge';
export async function POST(request: NextRequest) {
  try {
    if (Number(request.headers.get('content-length')) > MAX_INTAKE_RESUME_BYTES + MAX_INTAKE_PHOTO_BYTES + 256 * 1024) throw expectedHttpError('payload_too_large');
    const form = await request.formData().catch(() => { throw expectedHttpError('invalid_request'); });
    const file = form.get('resume'), photo = form.get('photo'), token = form.get('token'), serialized = form.get('payload');
    if ((file !== null && (!(file instanceof File) || !file.size)) || typeof token !== 'string' || typeof serialized !== 'string' || serialized.length > 200000
      || [...form.keys()].some(key => !['token', 'payload', 'resume', 'photo'].includes(key))
      || ['token', 'payload'].some(key => form.getAll(key).length !== 1) || form.getAll('resume').length > 1
      || form.getAll('photo').length > 1 || (photo !== null && (!(photo instanceof File) || !photo.size))) throw expectedHttpError('invalid_request');
    if (photo instanceof File && photo.size > MAX_INTAKE_PHOTO_BYTES) throw expectedHttpError('payload_too_large');
    if (file instanceof File && file.size > MAX_INTAKE_RESUME_BYTES) throw expectedHttpError('payload_too_large');
    let payload: unknown;
    try { payload = JSON.parse(serialized); } catch { throw expectedHttpError('invalid_request'); }
    const data = await submitCandidateIntake(env.DB, env.FILES, { token, payload,
      ...(file instanceof File ? {resume:{name:file.name,bytes:new Uint8Array(await file.arrayBuffer())}} : {}),
      ...(photo instanceof File ? {photo: {name: photo.name, bytes: new Uint8Array(await photo.arrayBuffer())}} : {}) });
    return NextResponse.json({ ok: true, data }, { headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } });
  } catch (error) {
    if (error instanceof CandidateIntakeValidationError) {
      const requestId = requestCorrelationId(request);
      logServerEvent('warn', {event: 'http.request.failed', requestId, route: '/api/public/recruitment-intake/submit', status: 400,
        outcome: 'failed', reasonCode: intakeValidationReasonCode(error.field)});
      return NextResponse.json({ ok: false, error: error.message, field: error.field, requestId }, { status: 400, headers: { 'Cache-Control': 'private, no-store' } });
    }
    return errorResponse({ request, route: '/api/public/recruitment-intake/submit', error, fallbackCode: 'INTAKE_SUBMIT_FAILED', fallbackMessage: '登记资料未提交，请稍后重试。' });
  }
}
