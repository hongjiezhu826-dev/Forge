import { env } from 'cloudflare:workers';
import type { NextRequest } from 'next/server';
import { requireTenantScope } from '../../auth/accountGroupContext';
import { getAuthenticatedUserFromRequest, unauthorizedResponse } from '../../auth/singleUserAuth';
import {
  addCeilingOpenFollowUp,
  cancelCeilingAssessment,
  checkCeilingOpenFollowUps,
  createCeilingAssessment,
  deleteCeilingAssessment,
  executeCeilingAssessment,
  getCeilingAssessment,
  getSelfCrossDiagnosis,
  listCeilingAssessments,
  lockScenarioAndGenerateShock,
  saveCeilingAssessment,
  startCeilingAssessment,
  unlockCeilingScenario,
} from '../../../db/ceilingAssessment';
import { backgroundScheduler } from '../../../lib/server/backgroundTasks';
import {
  generateCeilingOpenFollowUp,
  generateScenarioShock,
  requireCeilingModel,
  runCeilingAssessmentModel,
} from '../../../lib/server/ceilingModel';
import { errorResponse, expectedHttpError } from '../../../lib/server/httpErrors';
import { readBoundedJson } from '../../../lib/server/readBoundedJson';

export const runtime = 'edge';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const failure = (request: Request, error: unknown) =>
  errorResponse({
    request,
    route: '/api/ceiling-assessment',
    error,
    fallbackCode: 'CEILING_ASSESSMENT_UNAVAILABLE',
    fallbackMessage: '潜能上限测评暂时无法处理，请稍后重试。已保存的作答仍会保留。',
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
      const [item, crossDiagnosis] = await Promise.all([
        getCeilingAssessment(env.DB, scope, params.get('id')!),
        getSelfCrossDiagnosis(env.DB, scope),
      ]);
      return Response.json({ item, crossDiagnosis }, { headers });
    }
    const offset = Number(params.get('offset') ?? 0);
    return Response.json(await listCeilingAssessments(env.DB, scope, offset), { headers });
  } catch (error) {
    return failure(request, error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getAuthenticatedUserFromRequest(request);
    if (!session) return unauthorizedResponse(request);
    if (session.role === 'visitor' || session.role === 'recruitment_specialist') throw expectedHttpError('access_denied');
    const value = await readBoundedJson(request, 1_048_576);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw expectedHttpError('invalid_request');
    const body = value as Record<string, unknown>;
    const scope = requireTenantScope(session);

    if (body.action === 'create') {
      return Response.json({ item: await createCeilingAssessment(env.DB, scope) }, { headers });
    }
    if (typeof body.id !== 'string' || typeof body.expectedVersion !== 'number') {
      throw expectedHttpError('invalid_request');
    }
    const { id, expectedVersion } = body;

    if (body.action === 'save') {
      return Response.json(
        { item: await saveCeilingAssessment(env.DB, scope, { id, expectedVersion, answers: body.answers }) },
        { headers },
      );
    }
    if (body.action === 'lock_scenario') {
      if (typeof body.scenarioId !== 'string' || typeof body.step1Answer !== 'string') {
        throw expectedHttpError('invalid_request');
      }
      const item = await lockScenarioAndGenerateShock(
        env.DB,
        scope,
        { id, expectedVersion, scenarioId: body.scenarioId, step1Answer: body.step1Answer },
        request.signal,
        generateScenarioShock,
      );
      return Response.json({ item }, { headers });
    }
    if (body.action === 'unlock_scenario') {
      if (typeof body.scenarioId !== 'string') {
        throw expectedHttpError('invalid_request');
      }
      const item = await unlockCeilingScenario(env.DB, scope, {
        id,
        expectedVersion,
        scenarioId: body.scenarioId,
      });
      return Response.json({ item }, { headers });
    }
    if (body.action === 'check_open_followups') {
      const result = await checkCeilingOpenFollowUps(
        env.DB,
        scope,
        { id, expectedVersion },
        request.signal,
        generateCeilingOpenFollowUp,
      );
      return Response.json(result, { headers });
    }
    if (body.action === 'followup') {
      if (body.consent !== true) {
        return Response.json({ error: '请先确认本次 AI 作答信息的使用范围。' }, { status: 400, headers });
      }
      if (typeof body.questionId !== 'string' || typeof body.answer !== 'string') {
        throw expectedHttpError('invalid_request');
      }
      const item = await addCeilingOpenFollowUp(
        env.DB,
        scope,
        { id, expectedVersion, questionId: body.questionId, answer: body.answer },
        request.signal,
        generateCeilingOpenFollowUp,
      );
      return Response.json({ item }, { headers });
    }
    if (body.action === 'cancel') {
      return Response.json({ item: await cancelCeilingAssessment(env.DB, scope, id, expectedVersion) }, { headers });
    }
    if (body.action === 'delete') {
      await deleteCeilingAssessment(env.DB, scope, id, expectedVersion);
      return Response.json({ deletedId: id }, { headers });
    }
    if (body.action !== 'analyze') throw expectedHttpError('invalid_request');
    if (body.consent !== true) {
      return Response.json({ error: '请先确认本次 AI 作答信息的使用范围。' }, { status: 400, headers });
    }
    requireCeilingModel();
    const schedule = backgroundScheduler();
    const job = await startCeilingAssessment(env.DB, scope, id, expectedVersion);
    schedule(executeCeilingAssessment(env.DB, scope, job, runCeilingAssessmentModel));
    return Response.json({ item: job.item }, { status: 202, headers });
  } catch (error) {
    return failure(request, error);
  }
}
