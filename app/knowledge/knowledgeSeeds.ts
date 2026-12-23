export type KnowledgeKind = "background" | "case" | "method";
export type KnowledgeVisibility = "owner" | "members" | "personal";

export type KnowledgeSeed = {
  id: string;
  packId: "example-tenant" | "personal" | "lab";
  kind: KnowledgeKind;
  title: string;
  domain: string;
  summary: string;
  reuse: string;
  boundary: string;
  evidenceGrade: "E1" | "E2" | "E3" | "E4";
  visibility: KnowledgeVisibility;
  reviewDue: string;
  sourceRef: string;
  tags: string[];
};

export const KNOWLEDGE_SEED_VERSION = "5.1.0";

export const KNOWLEDGE_SEEDS: KnowledgeSeed[] = [];
