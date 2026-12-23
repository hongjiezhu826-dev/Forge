import {
  FeishuError,
  createFeishuCalendarEvent,
  deleteFeishuCalendarEvent,
  patchFeishuCalendarEvent,
  type FeishuCalendarEvent,
  type FeishuConfig,
  secureFeishuCalendar,
  syncFeishuEventAttendees,
} from "../lib/server/feishuClient";
import { feishuProjectMembers } from "./feishuAccess";

export type ReviewCalendarIo = {
  createEvent: (config: FeishuConfig, calendarId: string, input: FeishuCalendarEvent) => Promise<{ eventId: string }>;
  patchEvent: (config: FeishuConfig, calendarId: string, eventId: string, input: FeishuCalendarEvent) => Promise<void>;
  deleteEvent: (config: FeishuConfig, calendarId: string, eventId: string) => Promise<void>;
  addAttendees: (config: FeishuConfig, calendarId: string, eventId: string, openIds: string[]) => Promise<{ added: number }>;
  secureCalendar?: (config: FeishuConfig, calendarId: string) => Promise<void>;
};

export const defaultReviewCalendarIo: ReviewCalendarIo = {
  createEvent: createFeishuCalendarEvent,
  patchEvent: patchFeishuCalendarEvent,
  deleteEvent: deleteFeishuCalendarEvent,
  addAttendees: syncFeishuEventAttendees,
  secureCalendar: secureFeishuCalendar,
};

type Target = {
  id: string;
  project_id: string;
  meeting_no: number;
  title: string;
  starts_at: string;
  duration_minutes: number;
  attendees: string;
  minutes: string;
  feishu_event_id: string;
  feishu_synced_at: string;
  project_name: string;
  updated_at: string;
};

const SHANGHAI = "Asia/Shanghai";
/** starts_at is a Shanghai wall-clock "YYYY-MM-DDTHH:00"; Feishu timed events want Unix seconds. */
function shanghaiSeconds(value: string): number {
  return Math.floor(new Date(`${value}:00+08:00`).getTime() / 1000);
}
function shanghaiDay(clock: Date, offsetDays = 0): string {
  return new Date(clock.getTime() + offsetDays * 86400000).toLocaleDateString("en-CA", { timeZone: SHANGHAI });
}

function failureText(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 300) : "飞书同步未完成。";
}

/**
 * Only a remote event that is already gone may release its local reference.
 * Any other failure keeps the id so the next cycle retries; clearing it on a
 * network error would orphan the remote event with no way back to it.
 */
function remoteEventGone(error: unknown): boolean {
  const code = error instanceof FeishuError ? error.code : "";
  return /404|NOT_FOUND|NOTEXIST|19002/i.test(code);
}

function attendeeNames(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

/** Independent background job; never runs network requests inside a business transaction. */
export async function syncFeishuReviewMeetings(
  db: D1Database,
  config: FeishuConfig | null,
  enabled: boolean,
  io: ReviewCalendarIo = defaultReviewCalendarIo,
  clock = new Date(),
) {
  const idle = { created: 0, updated: 0, removed: 0, invited: 0 };
  if (!config || !enabled) return idle;
  const group = config.groupId;
  if(await db.prepare("SELECT 1 FROM account_group_deletion_jobs WHERE target_group_id=?").bind(group).first())return idle;
  const row = await db
    .prepare("SELECT calendar_id FROM feishu_calendar WHERE account_group_id=?")
    .bind(group)
    .first<{ calendar_id: string }>();
  const calendarId = row?.calendar_id ?? "";
  // The task-calendar job owns calendar creation; without it there is nowhere to put the meeting.
  if (!calendarId) return idle;
  await io.secureCalendar?.(config,calendarId);

  const from = `${shanghaiDay(clock, -1)}T00:00`;
  const to = `${shanghaiDay(clock, 60)}T23:00`;
  const targets = (
    await db
      .prepare(
        `SELECT m.id,m.project_id,m.meeting_no,m.title,m.starts_at,m.duration_minutes,m.attendees,m.minutes,
          m.feishu_event_id,m.feishu_synced_at,m.updated_at,p.name AS project_name
        FROM project_review_meetings m JOIN project_hubs p ON p.account_group_id=m.account_group_id AND p.id=m.project_id
        WHERE m.account_group_id=? AND m.deleted_at='' AND p.deleted_at='' AND p.lifecycle='active'
          AND (m.feishu_event_id<>'' OR (m.starts_at>=? AND m.starts_at<=?))
        ORDER BY m.feishu_synced_at,m.starts_at LIMIT 20`,
      )
      .bind(group, from, to)
      .all<Target>()
  ).results;

  let created = 0;
  let updated = 0;
  let invited = 0;
  const now = clock.toISOString();
  for (const target of targets) {
    // Saving or editing a meeting clears feishu_synced_at, so only those rows need a remote call.
    const start = shanghaiSeconds(target.starts_at);
    const names = attendeeNames(target.attendees);
    const minutes = target.minutes ? `\n纪要：${target.minutes.slice(0, 400)}` : "";
    const input: FeishuCalendarEvent = {
      summary: `[${target.project_name}] 第 ${target.meeting_no} 次复盘 · ${target.title}`,
      description: `参会人：${names.length ? names.join("、") : "未指定"}\n打开项目：${config.origin}/projects${minutes}`,
      date: target.starts_at.slice(0, 10),
      startTimestamp: String(start),
      endTimestamp: String(start + target.duration_minutes * 60),
    };
    try {
      let eventId = target.feishu_event_id;
      if (eventId && !target.feishu_synced_at) {
        await io.patchEvent(config, calendarId, eventId, input);
        updated++;
      } else if(!eventId) {
        const event = await io.createEvent(config, calendarId, input);
        eventId = event.eventId;
        created++;
        // Keep the remote identity even if inviting attendees fails afterwards.
        await db.prepare("UPDATE project_review_meetings SET feishu_event_id=? WHERE account_group_id=? AND id=?").bind(eventId,group,target.id).run();
      }
      const nameSet=new Set(names.map(name=>name.toLowerCase()));
      const openIds=(await feishuProjectMembers(db,group,target.project_id,config)).filter(a=>nameSet.has(a.username.toLowerCase())).map(a=>a.open_id);
      invited += (await io.addAttendees(config, calendarId, eventId, openIds)).added;
      await db
        .prepare(
          "UPDATE project_review_meetings SET feishu_event_id=?,feishu_synced_at=?,feishu_error='' WHERE account_group_id=? AND id=? AND updated_at=?",
        )
        .bind(eventId, now, group, target.id,target.updated_at)
        .run();
    } catch (error) {
      const message = failureText(error);
      await db
        .prepare("UPDATE project_review_meetings SET feishu_synced_at='',feishu_error=? WHERE account_group_id=? AND id=?")
        .bind(message, group, target.id)
        .run();
    }
  }

  // A meeting deleted in FORGE must leave the shared calendar too.
  let removed = 0;
  const gone = (
    await db
      .prepare(
        `SELECT id,feishu_event_id FROM project_review_meetings
        WHERE account_group_id=? AND (deleted_at<>'' OR NOT EXISTS(SELECT 1 FROM project_hubs p WHERE p.account_group_id=project_review_meetings.account_group_id AND p.id=project_review_meetings.project_id AND p.deleted_at='' AND p.lifecycle='active')) AND feishu_event_id<>'' LIMIT 20`,
      )
      .bind(group)
      .all<{ id: string; feishu_event_id: string }>()
  ).results;
  const releaseEvent = db.prepare(
    "UPDATE project_review_meetings SET feishu_event_id='',feishu_synced_at='' WHERE account_group_id=? AND id=?",
  );
  for (const item of gone) {
    try {
      await io.deleteEvent(config, calendarId, item.feishu_event_id);
      await releaseEvent.bind(group, item.id).run();
      removed++;
    } catch (error) {
      if (remoteEventGone(error)) {
        await releaseEvent.bind(group, item.id).run();
        removed++;
      } else {
        // Keep the id and surface the reason: the next cycle will try again.
        await db
          .prepare("UPDATE project_review_meetings SET feishu_error=? WHERE account_group_id=? AND id=?")
          .bind(failureText(error), group, item.id)
          .run();
      }
    }
  }
  return { created, updated, removed, invited };
}
