import type { UserRole } from "../app/auth/roles";

export type PlatformRole = "platform_owner" | "standard";
export type AccountGroupStatus = "active" | "suspended" | "archived";
export type MembershipStatus = "pending" | "active" | "disabled" | "removed";

export type AccountGroupRecord = Readonly<{
  id: string;
  code: string;
  name: string;
  status: AccountGroupStatus;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}>;

export type AccountGroupMembership = Readonly<{
  id: string;
  accountGroupId: string;
  userId: string;
  username: string;
  displayName: string;
  platformRole: PlatformRole;
  role: UserRole;
  status: MembershipStatus;
  version: number;
}>;

export type AccountGroupActor = Readonly<{ userId: string; username: string; tokenVersion?: number }>;

export type TenantScope = Readonly<{
  accountGroupId: string;
  accountGroupCode: string;
  accountGroupName: string;
  accountGroupStatus: "active";
  actorUserId: string;
  actorUsername: string;
  actorTokenVersion: number;
  membershipVersion: number | null;
  effectiveRole: UserRole;
  platformRole: PlatformRole;
}>;

export type AccountGroupContext = TenantScope | null;
