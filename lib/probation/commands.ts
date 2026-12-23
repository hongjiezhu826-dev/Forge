import { expectedHttpError } from "../server/httpErrors";
import type { CaseAction, CaseCommand } from "./types";

const versionActions = new Set<CaseAction>([
  "issue",
  "confirm",
  "return",
  "withdraw",
]);
const reviewActions = new Set<CaseAction>([
  "start",
  "self",
  "manager",
  "record",
  "acknowledge",
  "manual-close",
]);

export function readCaseCommand(
  method: string,
  path: string[],
  input: Record<string, unknown>,
): CaseCommand {
  const [section, target, action] = path;
  if (section === "goal-versions") {
    if (method === "POST" && path.length === 1)
      return { action: "draft", input };
    if (!/^[1-9]\d{0,7}$/u.test(target ?? ""))
      throw expectedHttpError("invalid_request");
    const version = Number(target);
    if (method === "PATCH" && path.length === 2)
      return { action: "edit", version, input };
    if (
      method === "POST" &&
      path.length === 3 &&
      versionActions.has(action as CaseAction)
    ) {
      return { action: action as CaseAction, version, input };
    }
  }
  if (method === "POST") {
    if (section === "checkins" && path.length === 1)
      return { action: "checkin", input };
    if (
      section === "checkins" &&
      path.length === 3 &&
      target &&
      action === "review"
    ) {
      return { action: "checkin-review", checkinId: target, input };
    }
    if (section === "reviews" && path.length === 2) {
      if (target === "return") return { action: "review-return", input };
      if (reviewActions.has(target as CaseAction))
        return { action: target as CaseAction, input };
    }
    if (section === "transfer" && path.length === 1)
      return { action: "transfer", input };
    if (section === "rebind" && path.length === 1)
      return { action: "rebind", input };
    if (section === "check-date" && path.length === 1)
      return { action: "check-date", input };
    if (section === "extend" && path.length === 1)
      return { action: "extend", input };
  }
  throw expectedHttpError("invalid_request");
}
