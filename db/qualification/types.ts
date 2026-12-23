import type { AuthenticatedUser } from "../../app/auth/singleUserAuth";
import type {
  AuditEntry,
  QualificationEmployee,
  QualificationIdp,
  QualificationReview,
  QualificationStandard,
  QualificationTrashItem,
} from "../../app/qualification/types";

export type QualificationWorkspaceRow = {
  username: string;
  payload: string;
  version: number;
  updated_at: string;
};

export type PublishedProfessionalQualificationSource = {
  standard: QualificationStandard;
  standardPayload: string;
  workspaceUsername: string;
  workspaceVersion: number;
  workspaceUpdatedAt: string;
};

export type QualificationSession = Pick<AuthenticatedUser, "userId" | "username" | "role" | "accountGroup">;

export type OwnerQualificationWorkspacePatch = {
  standardGroupOrder?: string[];
  standards?: QualificationStandard[];
  employees?: QualificationEmployee[];
  reviews?: QualificationReview[];
  idps?: QualificationIdp[];
  trash?: QualificationTrashItem[];
  audit?: AuditEntry[];
  removed?: Partial<Record<"standards" | "employees" | "reviews" | "idps", string[]>>;
  removedTrash?: string[];
};

export type QualificationEmployeeBindingScope = {
  canBind: boolean;
  allowedEmployeeRecordIds: ReadonlySet<string>;
};
