import { env } from "cloudflare:workers";
import type { ForgeProject, HrRelevance } from "../app/workbench/forgeTypes";

const CREATE_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS forge_projects (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    business_unit TEXT NOT NULL,
    owner TEXT NOT NULL,
    classification TEXT NOT NULL,
    primary_route TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    payload TEXT NOT NULL
  )
`;

const CREATE_UPDATED_AT_INDEX_SQL = `
  CREATE INDEX IF NOT EXISTS forge_projects_updated_at_idx
  ON forge_projects (updated_at DESC)
`;

const LIST_PROJECTS_SQL = `
  SELECT payload
  FROM forge_projects
  ORDER BY updated_at DESC, id ASC
`;

const UPSERT_PROJECT_SQL = `
  INSERT INTO forge_projects (
    id,
    name,
    business_unit,
    owner,
    classification,
    primary_route,
    updated_at,
    payload
  )
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    name = excluded.name,
    business_unit = excluded.business_unit,
    owner = excluded.owner,
    classification = excluded.classification,
    primary_route = excluded.primary_route,
    updated_at = excluded.updated_at,
    payload = excluded.payload
`;

const DELETE_PROJECT_SQL = "DELETE FROM forge_projects WHERE id = ?";

const HR_RELEVANCE_VALUES = new Set<HrRelevance>([
  "unreviewed",
  "hr_led",
  "joint",
  "business_led",
  "non_hr",
  "insufficient_evidence",
]);

const ROUTE_VALUES = new Set(["A", "B", "C", "D", "E", "F", "G", "H"]);

type ProjectPayloadValidation =
  | { ok: true; project: ForgeProject; serialized: string }
  | { ok: false; error: string };

type StoredProjectRow = {
  payload: string;
};

let initializationPromise: Promise<void> | undefined;

export class ForgeProjectsUnavailableError extends Error {
  constructor() {
    super("Forge project persistence is unavailable");
    this.name = "ForgeProjectsUnavailableError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasString(record: Record<string, unknown>, key: string) {
  return typeof record[key] === "string";
}

function hasArray(record: Record<string, unknown>, key: string) {
  return Array.isArray(record[key]);
}

function validateProjectShape(value: unknown): value is ForgeProject {
  if (!isRecord(value) || value.version !== 2) {
    return false;
  }

  if (
    !hasString(value, "id") ||
    !hasString(value, "updatedAt") ||
    !hasString(value, "projectName") ||
    !hasString(value, "businessUnit") ||
    !hasString(value, "owner") ||
    !hasString(value, "currentResult") ||
    !hasString(value, "targetResult") ||
    !hasString(value, "gapLocation") ||
    !hasString(value, "urgency") ||
    !hasString(value, "impact") ||
    !hasString(value, "managementDecision")
  ) {
    return false;
  }

  if (
    !hasArray(value, "evidence") ||
    !hasArray(value, "hypotheses") ||
    !hasArray(value, "contradictions") ||
    !hasArray(value, "levers") ||
    !hasArray(value, "mechanisms") ||
    !hasArray(value, "pilotActions") ||
    !hasArray(value, "selectedArtifacts") ||
    !hasArray(value, "aiHistory")
  ) {
    return false;
  }

  if (!isRecord(value.causality) || !isRecord(value.route)) {
    return false;
  }

  const classification = value.causality.classification;
  const primaryRoute = value.route.primary;

  return (
    typeof classification === "string" &&
    HR_RELEVANCE_VALUES.has(classification as HrRelevance) &&
    typeof primaryRoute === "string" &&
    ROUTE_VALUES.has(primaryRoute) &&
    Array.isArray(value.route.secondary)
  );
}

function getD1(): D1Database {
  const db = (env as { DB?: D1Database }).DB;

  if (!db) {
    throw new ForgeProjectsUnavailableError();
  }

  return db;
}

async function initialize(db: D1Database) {
  if (!initializationPromise) {
    initializationPromise = db
      .batch([
        db.prepare(CREATE_TABLE_SQL),
        db.prepare(CREATE_UPDATED_AT_INDEX_SQL),
      ])
      .then(() => undefined)
      .catch((error: unknown) => {
        initializationPromise = undefined;
        throw error;
      });
  }

  await initializationPromise;
}

async function withD1<T>(operation: (db: D1Database) => Promise<T>): Promise<T> {
  try {
    const db = getD1();
    await initialize(db);
    return await operation(db);
  } catch (error) {
    if (error instanceof ForgeProjectsUnavailableError) {
      throw error;
    }

    throw new ForgeProjectsUnavailableError();
  }
}

export function validateForgeProjectPayload(
  value: unknown
): ProjectPayloadValidation {
  if (!validateProjectShape(value)) {
    return {
      ok: false,
      error: "project payload must be a complete FORGE project with version 2",
    };
  }

  const id = value.id.trim();
  if (!id || id.length > 128) {
    return {
      ok: false,
      error: "project id must contain between 1 and 128 characters",
    };
  }

  const updatedAt = Date.parse(value.updatedAt);
  if (!Number.isFinite(updatedAt)) {
    return {
      ok: false,
      error: "project updatedAt must be a valid date",
    };
  }

  const project: ForgeProject = {
    ...value,
    id,
    methodology:
      isRecord(value.methodology) &&
      typeof value.methodology.name === "string"
        ? (value.methodology as ForgeProject["methodology"])
        : {
            name: "",
            problemSolved: "",
            whyFit: "",
            applicationSteps: [],
            boundary: "",
            supportingMethods: [],
          },
    generatedTools: Array.isArray(value.generatedTools)
      ? (value.generatedTools as ForgeProject["generatedTools"])
      : [],
    solutionCoCreation:
      isRecord(value.solutionCoCreation) &&
      Array.isArray(value.solutionCoCreation.candidates)
        ? (value.solutionCoCreation as ForgeProject["solutionCoCreation"])
        : {
            phase: "diagnosis",
            candidates: [],
            selectedCandidateId: "",
            selectionNote: "",
            updatedAt: "",
          },
  };

  let serialized: string;
  try {
    serialized = JSON.stringify(project);
  } catch {
    return { ok: false, error: "project payload must be valid JSON" };
  }

  if (!serialized || serialized.length > 2_000_000) {
    return {
      ok: false,
      error: "project payload must be smaller than 2 MB",
    };
  }

  return { ok: true, project, serialized };
}

export async function listForgeProjects(): Promise<ForgeProject[]> {
  return withD1(async (db) => {
    const result = await db
      .prepare(LIST_PROJECTS_SQL)
      .all<StoredProjectRow>();
    const projects: ForgeProject[] = [];

    for (const row of result.results ?? []) {
      let payload: unknown;
      try {
        payload = JSON.parse(row.payload);
      } catch {
        throw new ForgeProjectsUnavailableError();
      }

      const validation = validateForgeProjectPayload(payload);
      if (!validation.ok) {
        throw new ForgeProjectsUnavailableError();
      }

      projects.push(validation.project);
    }

    return projects;
  });
}

export async function upsertForgeProject(
  project: ForgeProject,
  serialized?: string
): Promise<void> {
  const payload = serialized ?? JSON.stringify(project);

  await withD1(async (db) => {
    await db
      .prepare(UPSERT_PROJECT_SQL)
      .bind(
        project.id,
        project.projectName,
        project.businessUnit,
        project.owner,
        project.causality.classification,
        project.route.primary,
        project.updatedAt,
        payload
      )
      .run();
  });
}

export async function deleteForgeProject(id: string): Promise<boolean> {
  return withD1(async (db) => {
    const result = await db.prepare(DELETE_PROJECT_SQL).bind(id).run();
    return (result.meta?.changes ?? 0) > 0;
  });
}
