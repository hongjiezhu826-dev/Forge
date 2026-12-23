export type DeletionStage = "freeze" | "drain" | "inventory" | "objects" | "rows" | "identities" | "verify";
export type DeletionStatus = "pending" | "running" | "blocked" | "completed";
export type DeletionCounts = { accounts: number; protectedAccounts: number; records: number; objects: number; bytes: number };
export type DeletionPreview = { token: string; groupId: string; name: string; code: string; version: number; expiresAt: string; counts: DeletionCounts };
export type DeletionProgress = { id: string; groupId: string; code: string; status: DeletionStatus; stage: DeletionStage; counts: DeletionCounts; processedObjects: number; processedRows: number; errorCode: string; updatedAt: string };
export type DeletionObject = { key: string; bytes: number; source: string; uploadId: string; etag: string };
export type DeletionAccount = { id: string; username: string; avatarKey: string; tokenVersion: number };
export type DeletionInventory = { counts: DeletionCounts; digest: string; revision: number; schemaSnapshot: string; referenceSnapshot:string; objects: DeletionObject[]; accounts: DeletionAccount[]; tables: { name: string; count: number }[] };
