import {dispatchProbationNotifications} from "../db/probationNotifications";
import { runWeeklyReports } from "../db/weeklyReports/dispatch";
/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { materializeAllAutomationCandidates } from "../db/automations";
import { processFileCompensations } from "../db/fileCompensations";
import { publishPendingDomainEvents } from "../db/operatingMemory";
import { reconcileUserSummaryProjections } from "../db/performanceFoundation";
import { processPurgeJobs } from "../db/forgeOperations";
import { syncAllFeishuRecruitmentMail } from "../db/recruitmentMail";
import { withBackgroundTasks } from "../lib/server/backgroundTasks";
import { logServerEvent } from "../lib/server/safeLogger";
import {
  recoverExpiredAiRuns,
  recoverPendingApplyReceipts,
} from "../features/ai/executionContext";
import { purgeExpiredAiRunsSystem } from "../features/ai/runRepository";
import { createScheduledLogAdapter, runScheduledJobs, selectScheduledJobs, type ScheduledJob } from "./scheduledJobs";
import {withStorageRuntimeContext} from '../db/accountGroupDeletion/runtime';
import {stakeholderAlertJob} from './stakeholderAlerts';
import {dispatchFeishuNotifications} from "../db/feishuNotifications";
import {dispatchSupplyDeliveries} from "../db/administrationDeliveries";
import {dispatchRecruitmentRecommendations} from '../db/recruitment/recommendations';
import {dispatchRecommendationReplyNotifications} from '../db/recruitment/recommendationReplyNotifications';
import {refreshFeishuTaskCards} from "../db/feishuTaskCards";
import {dispatchFeishuGroupEvents} from "../db/feishuGroupEvents";
import {syncFeishuCalendar} from "../db/feishuCalendar";
import {syncFeishuReviewMeetings} from "../db/reviewMeetingCalendar";
import {syncFeishuRecruitmentInterviews} from "../db/recruitment/interviewCalendar";
import {feishuConfig,feishuCalendarSyncEnabled} from "../lib/server/feishuClient";
import {materializeProjectCollaboration} from '../db/projectCollaborationDelivery';
import {processRegisteredFeishuIntegrations,processFeishuIntegrationRetention,processRegisteredFeishuTasks} from './feishuIntegrationRegistry';
import {expireDueOfferApprovals} from '../db/recruitment/offerApprovals';
import { runScheduledRecruitmentMaintenance } from "../db/recruitment/maintenance";
import { directorySyncConfig, refreshFeishuDirectoryAlerts, syncFeishuOrganizationDirectory } from "../db/core/feishuDirectory";
import { legacyBusinessQuery } from "../app/login/returnTo";
import { resolveMobileEdgeRedirect } from "../lib/mobile/edgeRouting";

// 与 app/auth/singleUserAuth.ts 中 AUTH_COOKIE_NAME 保持一致，避免在 Worker 入口引入 next/headers。
const AUTH_COOKIE_NAME = "forge_hr_session";

interface WorkerEnv extends CloudflareEnv {
  FORGE_STORAGE_RUNTIME_ID?: unknown;
  FORGE_STORAGE_RUNTIME_EPOCH?: unknown;
  ASSETS: Fetcher;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

const REGULAR_SCHEDULED_JOBS = [
  { name: "automation-materialization", run: () => materializeAllAutomationCandidates() },
  { name: "domain-event-publication", run: () => publishPendingDomainEvents() },
  { name: "global-status-projection", run: () => reconcileUserSummaryProjections(25) },
  { name: "operations-cycle-purge", run: () => processPurgeJobs() },
  { name: "recruitment-mail-sync", run: () => syncAllFeishuRecruitmentMail() },
  { name: "file-compensation", run: () => processFileCompensations(25) },
] satisfies readonly ScheduledJob[];

const AI_RECOVERY_JOBS = [
  {
    name: "ai-run-recovery",
    run: async () => {
      const [runs, receipts] = await Promise.all([
        recoverExpiredAiRuns(25),
        recoverPendingApplyReceipts(25),
      ]);
      return { receipts, runs };
    },
  },
] satisfies readonly ScheduledJob[];

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if(url.pathname === '/api/internal/enterprise-deletion') {
      return Response.json({code:'ENTERPRISE_MANAGEMENT_RETIRED'},{status:410,headers:{'Cache-Control':'no-store'}});
    }

    const mobileRedirect = resolveMobileEdgeRedirect(request, url);
    if (mobileRedirect) return mobileRedirect;

    // 工作台的流式外壳可能先发出 200，需在渲染前完成可确定的文档跳转。
    // 携带会话的工作台请求仍由 requireSingleUser 校验。
    if (
      (url.pathname === "/" || url.pathname === "/today") &&
      (request.method === "GET" || request.method === "HEAD") &&
      !request.headers.get("rsc") &&
      !url.searchParams.has("_rsc")
    ) {
      const cookieHeader = request.headers.get("cookie") ?? "";
      const hasSessionCookie = cookieHeader.split(";").some(cookie => cookie.trimStart().startsWith(`${AUTH_COOKIE_NAME}=`));
      if (url.pathname === "/today" && !hasSessionCookie) {
        const login = new URL("/login", url);
        login.searchParams.set("returnTo", url.pathname + url.search);
        return Response.redirect(login, 307);
      }
      if (url.pathname === "/" && hasSessionCookie) {
        const query: Record<string, string | string[]> = {};
        for (const key of new Set(url.searchParams.keys())) {
          const values = url.searchParams.getAll(key);
          query[key] = values.length > 1 ? values : values[0];
        }
        const safeParams = legacyBusinessQuery(query);
        const suffix = safeParams.size ? `?${safeParams.toString()}` : "";
        return Response.redirect(new URL(`/today${suffix}`, url), 307);
      }
    }

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    return withStorageRuntimeContext(env,()=>withBackgroundTasks(ctx,()=>handler.fetch(request, env, ctx)));
  },
  async scheduled(controller: ScheduledController, workerEnv: WorkerEnv, ctx: ExecutionContext) {
    const safeScheduledLogger = createScheduledLogAdapter(crypto.randomUUID(), logServerEvent);
    const scheduledJobs = controller.cron === "*/5 * * * *" ? [{name:"recruitment-mail-sync" as const,run:()=>syncAllFeishuRecruitmentMail()}] : controller.cron === "*/2 * * * *" ? [{name:"feishu-calendar" as const,run:()=>syncFeishuCalendar(workerEnv.DB,feishuConfig(),feishuCalendarSyncEnabled())},{ name: "feishu-notifications" as const, run: () => dispatchFeishuNotifications(workerEnv.DB,feishuConfig()) },{name:"recruitment-recommendations" as const,run:()=>dispatchRecruitmentRecommendations(workerEnv.DB,feishuConfig())},{ name: "feishu-task-cards" as const, run: () => refreshFeishuTaskCards(workerEnv.DB,feishuConfig()) },{ name: "feishu-group-events" as const, run: () => dispatchFeishuGroupEvents(workerEnv.DB,feishuConfig()) },{ name: "feishu-review-meetings" as const, run: () => syncFeishuReviewMeetings(workerEnv.DB,feishuConfig(),feishuCalendarSyncEnabled()) },{ name: 'feishu-recruitment-interviews' as const, run: () => syncFeishuRecruitmentInterviews(workerEnv.DB, feishuConfig(), feishuCalendarSyncEnabled()) }] : selectScheduledJobs(controller.cron, {
      recovery: AI_RECOVERY_JOBS,
      stakeholders: [
        stakeholderAlertJob(workerEnv.DB),
        { name: "project-collaboration", run: () => materializeProjectCollaboration(workerEnv.DB) },
        { name: "recruitment-maintenance", run: () => runScheduledRecruitmentMaintenance(workerEnv.DB) },
        { name: "feishu-directory-sync", run: async () => {
          await refreshFeishuDirectoryAlerts(workerEnv.DB);
          return syncFeishuOrganizationDirectory(workerEnv.DB, directorySyncConfig());
        } },
      ],
      regular: [
          ...REGULAR_SCHEDULED_JOBS,
          stakeholderAlertJob(workerEnv.DB),
          { name: "ai-run-retention", run: () => purgeExpiredAiRunsSystem(workerEnv.DB) },
        ],
    });
    const jobs = controller.cron === '*/2 * * * *'
      ? [...scheduledJobs,
        { name: "weekly-reports" as const, run: () => runWeeklyReports(workerEnv.DB) },
        { name: 'probation-bot-notifications' as const, run: () => dispatchProbationNotifications(workerEnv.DB) },
        { name: 'administration-deliveries' as const, run: () => dispatchSupplyDeliveries(workerEnv.DB, feishuConfig()) },
        { name: 'recommendation-reply-notifications' as const, run: () => dispatchRecommendationReplyNotifications(workerEnv.DB, feishuConfig()) },
        { name: 'feishu-integrations' as const, run: () => processRegisteredFeishuIntegrations(workerEnv.DB, feishuConfig()) },
        { name: 'feishu-integration-retention' as const, run: () => processFeishuIntegrationRetention(workerEnv.DB) },
        { name: 'feishu-task-center' as const, run: () => processRegisteredFeishuTasks(workerEnv.DB, feishuConfig()) },
        { name: 'recruitment-offer-expiry' as const, run: () => expireDueOfferApprovals(workerEnv.DB) },
      ]
      : scheduledJobs;
    ctx.waitUntil(withStorageRuntimeContext(workerEnv,()=>withBackgroundTasks(ctx,()=>runScheduledJobs(jobs, safeScheduledLogger))));
  },
};

export default worker;
