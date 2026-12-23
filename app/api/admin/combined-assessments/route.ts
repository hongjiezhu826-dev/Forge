import { env } from 'cloudflare:workers';
import type { NextRequest } from 'next/server';
import { requireTenantScope } from '../../../auth/accountGroupContext';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../../auth/singleUserAuth';
import {
  deleteCombinedForOwner,
  executeCombinedAssessment,
  getCombinedForOwner,
  listCombinedForOwner,
  startCombinedForOwner,
} from '../../../../db/combinedAssessment';
import { backgroundScheduler } from '../../../../lib/server/backgroundTasks';
import { requireCombinedModel, runCombinedAssessmentModel } from '../../../../lib/server/combinedModel';
import { errorResponse, expectedHttpError } from '../../../../lib/server/httpErrors';
import { readBoundedJson } from '../../../../lib/server/readBoundedJson';

export const runtime = 'edge';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

export async function GET(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const scope = requireTenantScope(session);
    const params = request.nextUrl.searchParams;
    const id = params.get('id');
    if (id !== null) {
      if (params.size !== 1) throw expectedHttpError('invalid_request');
      return Response.json(await getCombinedForOwner(env.DB, scope, id), { headers });
    }
    const offset = params.get('offset') ?? '0';
    if (
      [...params.keys()].some(k => !['offset', 'q'].includes(k) || params.getAll(k).length > 1) ||
      !/^\d+$/.test(offset) ||
      !Number.isSafeInteger(Number(offset))
    ) {
      throw expectedHttpError('invalid_request');
    }
    return Response.json(await listCombinedForOwner(env.DB, scope, Number(offset), params.get('q')?.trim() ?? ''), {
      headers,
    });
  } catch (error) {
    return errorResponse({
      request,
      route: '/api/admin/combined-assessments',
      error,
      fallbackCode: 'COMBINED_RESULTS_UNAVAILABLE',
      fallbackMessage: '双测综合报告记录暂时无法读取，请稍后重试。',
    });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const body = await readBoundedJson(request, 4096);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw expectedHttpError('invalid_request');
    }
    const input = body as Record<string, unknown>;
    if (input.action !== 'generate' || typeof input.userId !== 'string' || !input.userId) {
      throw expectedHttpError('invalid_request');
    }
    requireCombinedModel();
    const scope = requireTenantScope(session);
    const schedule = backgroundScheduler();
    const job = await startCombinedForOwner(env.DB, scope, input.userId);
    schedule(executeCombinedAssessment(env.DB, scope, job, runCombinedAssessmentModel));
    return Response.json({ item: job.item }, { status: 202, headers });
  } catch (error) {
    return errorResponse({
      request,
      route: '/api/admin/combined-assessments',
      error,
      fallbackCode: 'COMBINED_GENERATE_FAILED',
      fallbackMessage: '无法发起双测综合报告生成，请稍后重试。',
    });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    const input = await readBoundedJson(request, 2048);
    if (!input || typeof input !== 'object' || request.nextUrl.searchParams.size) {
      throw expectedHttpError('invalid_request');
    }
    const body = input as Record<string, unknown>;
    if (
      Object.keys(body).length !== 3 ||
      body.confirm !== true ||
      typeof body.id !== 'string' ||
      typeof body.completedAt !== 'string' ||
      !body.completedAt
    ) {
      throw expectedHttpError('invalid_request');
    }
    await deleteCombinedForOwner(env.DB, requireTenantScope(session), body.id, body.completedAt);
    return Response.json({ deleted: true }, { headers });
  } catch (error) {
    return errorResponse({
      request,
      route: '/api/admin/combined-assessments',
      error,
      fallbackCode: 'COMBINED_DELETE_FAILED',
      fallbackMessage: '综合报告删除未完成，请刷新后核对。',
    });
  }
}
