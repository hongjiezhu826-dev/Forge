import type { RecruitmentActor } from "./types";
import { namedActionHandler, type RecruitmentNamedActionOperations } from "./actionPersistence";

export function documentActionHandlers(operations: RecruitmentNamedActionOperations) {
  return {
    confirm_extraction: namedActionHandler(operations, "confirmExtraction"), update_document_text: namedActionHandler(operations, "updateDocumentText"), delete_document: namedActionHandler(operations, "deleteDocument"),
  };
}

type DocumentRow = Record<string, unknown> & { id: string; version?: number; extracted_text?: string };

export type RecruitmentDocumentsRepository = {
  registerDocument(input: Record<string, unknown>): Promise<DocumentRow>;
  findDocument(documentId: string): Promise<DocumentRow | null>;
  findDocumentAnalysisTarget(documentId: string): Promise<Record<string, unknown> | null>;
  updateDocument(documentId: string, patch: Record<string, unknown>): Promise<DocumentRow>;
  confirmDocumentExtraction(input: Record<string, unknown>): Promise<DocumentRow>;
  deleteDocument(documentId: string, input: Record<string, unknown>): Promise<void>;
  canAccessDocument(actor: RecruitmentActor, document: DocumentRow): Promise<boolean>;
  /**
   * Compatibility persistence methods are deliberately semantic: the service has
   * no access to a database or to a generic SQL/action escape hatch.
   */
  registerRecruitmentDocument?: (actor: RecruitmentActor, input: Record<string, unknown>) => Promise<Record<string, unknown>>;
  getRecruitmentDocument?: (actor: RecruitmentActor, documentId: string) => Promise<Record<string, unknown> | null>;
  getRecruitmentDocumentAnalysisTarget?: (actor: RecruitmentActor, documentId: string) => Promise<Record<string, unknown>>;
  updateRecruitmentDocument?: (actor: RecruitmentActor, documentId: string, input: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
  confirmRecruitmentDocumentExtraction?: (actor: RecruitmentActor, documentId: string, fields: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
  deleteRecruitmentDocument?: (actor: RecruitmentActor, documentId: string) => Promise<Record<string, unknown>>;
};

export type RecruitmentDocumentsDependencies = {
  repository: RecruitmentDocumentsRepository;
  clock: () => Date;
  idFactory: () => string;
};

export type RecruitmentDocumentsService = {
  register(actor: RecruitmentActor, input: Record<string, unknown>): Promise<DocumentRow>;
  get(actor: RecruitmentActor, documentId: string): Promise<DocumentRow | null>;
  getAnalysisTarget(actor: RecruitmentActor, documentId: string): Promise<Record<string, unknown> | null>;
  update(actor: RecruitmentActor, documentId: string, input: Record<string, unknown>): Promise<DocumentRow | null>;
  confirm(actor: RecruitmentActor, documentId: string, confirmedFields: Record<string, unknown>): Promise<DocumentRow | null>;
  delete(actor: RecruitmentActor, documentId: string): Promise<boolean | Record<string, unknown> | null>;
  runAction(actor: RecruitmentActor, action: "confirm_extraction" | "update_document_text" | "delete_document", input: Record<string, unknown>): Promise<Record<string, unknown> | null>;
};

function text(value: unknown, fallback = "") {
  return typeof value === "string" ? value.trim() : fallback;
}

export function createRecruitmentDocumentsService(dependencies: RecruitmentDocumentsDependencies): RecruitmentDocumentsService {
  const audit = () => ({
    auditId: dependencies.idFactory(),
    occurredAt: dependencies.clock().toISOString(),
  });
  const accessible = async (actor: RecruitmentActor, documentId: string) => {
    const document = await dependencies.repository.findDocument(documentId);
    if (!document || !await dependencies.repository.canAccessDocument(actor, document)) return null;
    return document;
  };

  return {
    async register(actor, input) {
      if (dependencies.repository.registerRecruitmentDocument) {
        return dependencies.repository.registerRecruitmentDocument(actor, input) as Promise<DocumentRow>;
      }
      return dependencies.repository.registerDocument({ ...input, actorUsername: actor.username, ...audit() });
    },
    async get(actor, documentId) {
      if (dependencies.repository.getRecruitmentDocument) {
        return dependencies.repository.getRecruitmentDocument(actor, documentId) as Promise<DocumentRow | null>;
      }
      return accessible(actor, documentId);
    },
    async getAnalysisTarget(actor, documentId) {
      if (dependencies.repository.getRecruitmentDocumentAnalysisTarget) {
        return dependencies.repository.getRecruitmentDocumentAnalysisTarget(actor, documentId);
      }
      if (!await accessible(actor, documentId)) return null;
      return dependencies.repository.findDocumentAnalysisTarget(documentId);
    },
    async update(actor, documentId, input) {
      if (dependencies.repository.updateRecruitmentDocument) {
        return dependencies.repository.updateRecruitmentDocument(actor, documentId, input) as Promise<DocumentRow | null>;
      }
      const document = await accessible(actor, documentId);
      if (!document) return null;
      return dependencies.repository.updateDocument(documentId, {
        extractedText: input.extractedText === undefined ? String(document.extracted_text ?? "") : text(input.extractedText),
        proposedFields: input.proposedFields ?? {},
        extractionError: input.extractionError === undefined ? "" : text(input.extractionError),
        expectedVersion: Number(document.version ?? 1),
        actorUsername: actor.username,
        ...audit(),
      });
    },
    async confirm(actor, documentId, confirmedFields) {
      if (dependencies.repository.confirmRecruitmentDocumentExtraction) {
        return dependencies.repository.confirmRecruitmentDocumentExtraction(actor, documentId, confirmedFields) as Promise<DocumentRow | null>;
      }
      const document = await accessible(actor, documentId);
      if (!document || !Object.keys(confirmedFields).length) return null;
      return dependencies.repository.confirmDocumentExtraction({
        documentId,
        confirmedFields,
        expectedVersion: Number(document.version ?? 1),
        actorUsername: actor.username,
        ...audit(),
      });
    },
    async delete(actor, documentId) {
      if (dependencies.repository.deleteRecruitmentDocument) {
        return dependencies.repository.deleteRecruitmentDocument(actor, documentId);
      }
      if (!await accessible(actor, documentId)) return null;
      await dependencies.repository.deleteDocument(documentId, { actorUsername: actor.username, ...audit() });
      return true;
    },
    async runAction(actor, action, input) {
      const documentId = text(input.documentId ?? input.id);
      if (!documentId) return null;
      if (action === "confirm_extraction") return this.confirm(actor, documentId, input.confirmedFields as Record<string, unknown> ?? {});
      if (action === "update_document_text") return this.update(actor, documentId, input);
      return this.delete(actor, documentId).then((deleted) => deleted ? { id: documentId, deleted } : null);
    },
  };
}
