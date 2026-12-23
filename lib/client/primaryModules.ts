export const primaryModulePaths = {
  today: ["/", "/today", "/operations"],
  projects: ["/projects"],
  inbox: ["/inbox", "/trash"],
  employees: ["/admin/employees"],
  recruitment: ["/recruitment"],
  qualification: ["/qualification"],
  "talent-map": ["/talent-map", "/succession-map"],
  "talent-assessment": ["/talent-assessment"],
  probation: ["/probation"],
  administration: ["/administration"],
  knowledge: ["/knowledge-hub", "/knowledge", "/my-knowledge"],
  messages: ["/messages"],
  system: ["/admin/users"],
  profile: ["/profile"],
} as const;

export const hrBotMonitorPath = "/profile/hr-bot";
export const hrBotLeaveBalancePath = "/admin/hr-bot-leave-balances";

export function matchesModulePath(pathname: string, path: string): boolean {
  return pathname === path || (path !== "/" && pathname.startsWith(path + "/"));
}

export function isHrBotMonitorPath(pathname: string): boolean {
  return matchesModulePath(pathname, hrBotMonitorPath) || matchesModulePath(pathname, hrBotLeaveBalancePath);
}
