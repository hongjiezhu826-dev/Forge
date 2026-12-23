import { env } from 'cloudflare:workers';
import type { NextRequest } from 'next/server';
import { requireTenantScope } from '../../auth/accountGroupContext';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../auth/singleUserAuth';
import {
  cancelCombinedAssessment,
  deleteCombinedAssessment,
  executeCombinedAssessment,
  getCombinedAssessment,
  listCombinedAssessments,
  startCombinedAssessment,
} from '../../../db/combinedAssessment';
import { backgroundScheduler } from '../../../lib/server/backgroundTasks';
import { requireCombinedModel, runCombinedAssessmentModel } from '../../../lib/server/combinedModel';
import { errorResponse, expectedHttpError } from '../../../lib/server/httpErrors';
import { readBoundedJson } from '../../../lib/server/readBoundedJson';

export const runtime = 'edge';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const failure = (request: Request, error: unknown) =>
  errorResponse({
    request,
    route: '/api/combined-assessment',
    error,
    fallbackCode: 'COMBINED_ASSESSMENT_UNAVAILABLE',
    fallbackMessage: '双测综合报告暂时无法处理，两份独立报告不受影响，请稍后重试。',
  });

export async function GET(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    if (session.role === 'visitor' || session.role === 'recruitment_specialist') throw expectedHttpError('access_denied');
    const scope = requireTenantScope(session);
    const params = request.nextUrl.searchParams;
    if ([...params.keys()].some(k => !['id', 'offset'].includes(k)) || (params.has('id') && params.has('offset'))) {
      throw expectedHttpError('invalid_request');
    }
    if (params.has('id')) {
      return Response.json({ item: await getCombinedAssessment(env.DB, scope, params.get('id')!) }, { headers });
    }
    const offset = Number(params.get('offset') ?? 0);
    return Response.json(await listCombinedAssessments(env.DB, scope, offset), { headers });
  } catch (error) {
    return failure(request, error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    if (session.role === 'visitor' || session.role === 'recruitment_specialist') throw expectedHttpError('access_denied');
    const value = await readBoundedJson(request, 65_536);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw expectedHttpError('invalid_request');
    const body = value as Record<string, unknown>;
    const scope = requireTenantScope(session);

    if (body.action === 'generate') {
      if (body.consent !== true) {
        return Response.json({ error: '请先确认将两套已完成测评结果合并送交 AI 生成双测综合报告。' }, { status: 400, headers });
      }
      requireCombinedModel();
      const schedule = backgroundScheduler();
      const job = await startCombinedAssessment(env.DB, scope, {
        fulfillmentId: typeof body.fulfillmentId === 'string' ? body.fulfillmentId : undefined,
        ceilingId: typeof body.ceilingId === 'string' ? body.ceilingId : undefined,
      });
      schedule(executeCombinedAssessment(env.DB, scope, job, runCombinedAssessmentModel));
      return Response.json({ item: job.item }, { status: 202, headers });
    }

    if (typeof body.id !== 'string' || typeof body.expectedVersion !== 'number') {
      throw expectedHttpError('invalid_request');
    }
    if (body.action === 'cancel') {
      return Response.json({ item: await cancelCombinedAssessment(env.DB, scope, body.id, body.expectedVersion) }, { headers });
    }
    if (body.action === 'delete') {
      await deleteCombinedAssessment(env.DB, scope, body.id, body.expectedVersion);
      return Response.json({ deletedId: body.id }, { headers });
    }
    throw expectedHttpError('invalid_request');
  } catch (error) {
    return failure(request, error);
  }
}
