import type { QualificationStandard, Requirement } from "./types";

type CapabilityCodeReference = Pick<Requirement, "category" | "groupCode" | "code" | "dimension" | "name">;

type PositionCodeReference = {
  position: string;
  requirements: CapabilityCodeReference[];
};

type GroupCodeParts = {
  position: string;
  capability: string;
  sequence: string;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function cleanText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function labelKey(value: unknown) {
  return cleanText(value)
    .normalize("NFKC")
    .toLocaleLowerCase("zh-CN")
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

function parseGroupCode(value: string): GroupCodeParts | null {
  const match = value.trim().match(/^([A-Z0-9]{2,})-([A-Z0-9]{2,})-(\d{2})$/i);
  if (!match) return null;
  return {
    position: match[1].toUpperCase(),
    capability: match[2].toUpperCase(),
    sequence: match[3],
  };
}

function groupCodeFromItemCode(value: string) {
  const match = value.trim().match(/^(.+-\d{2})-[A-Z]+$/i);
  return match && parseGroupCode(match[1]) ? match[1] : "";
}

function mostFrequent(values: string[]) {
  const counts = new Map<string, number>();
  for (const value of values.filter(Boolean)) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].sort((left, right) => right[1] - left[1])[0]?.[0] ?? "";
}

function deterministicLetters(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const unsigned = hash >>> 0;
  return `${String.fromCharCode(65 + (unsigned % 26))}${String.fromCharCode(65 + (Math.floor(unsigned / 26) % 26))}`;
}

function abbreviation(value: string, seed: string) {
  const latinParts = value.toUpperCase().match(/[A-Z0-9]+/g) ?? [];
  const [firstPart, secondPart] = latinParts;
  if (firstPart && secondPart) return `${firstPart.charAt(0)}${secondPart.charAt(0)}`;
  if (firstPart && firstPart.length >= 2) return firstPart.slice(0, 2);
  return deterministicLetters(`${seed}|${value}`);
}

function alphabeticSuffix(index: number) {
  let current = index;
  let suffix = "";
  while (current >= 0) {
    suffix = String.fromCharCode(65 + (current % 26)) + suffix;
    current = Math.floor(current / 26) - 1;
  }
  return suffix;
}

function nextItemCode(groupCode: string, usedItemCodes: Set<string>) {
  for (let index = 0; index < 702; index += 1) {
    const candidate = `${groupCode}-${alphabeticSuffix(index)}`;
    if (!usedItemCodes.has(candidate.toUpperCase())) return candidate;
  }
  return `${groupCode}-${Date.now().toString(36).toUpperCase()}`;
}

function positionReferences(value: unknown): PositionCodeReference[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 120).flatMap((raw) => {
    const item = asRecord(raw);
    const position = cleanText(item.position);
    const directRequirements = Array.isArray(item.requirements) ? item.requirements : [];
    const levelRequirements = Array.isArray(item.levels)
      ? item.levels.flatMap((level) => {
          const levelRecord = asRecord(level);
          return Array.isArray(levelRecord.requirements) ? levelRecord.requirements : [];
        })
      : [];
    const requirements = [...directRequirements, ...levelRequirements].slice(0, 800).flatMap((requirementRaw) => {
      const requirement = asRecord(requirementRaw);
      if (cleanText(requirement.category) !== "key-capability") return [];
      return [{
        category: "key-capability" as const,
        groupCode: cleanText(requirement.groupCode),
        code: cleanText(requirement.code),
        dimension: cleanText(requirement.dimension),
        name: cleanText(requirement.name),
      }];
    });
    return position && requirements.length ? [{ position, requirements }] : [];
  });
}

/**
 * Produces a bounded code-reference snapshot for AI extraction. Published and
 * recently updated standards win so missing codes can follow the current job
 * architecture without sending full standard bodies to the provider.
 */
export function qualificationCapabilityCodeReferences(standards: QualificationStandard[]) {
  return [...standards]
    .sort((left, right) => {
      const statusDifference = Number(right.status === "published") - Number(left.status === "published");
      return statusDifference || right.updatedAt.localeCompare(left.updatedAt);
    })
    .slice(0, 100)
    .flatMap((standard) => {
      const requirements = standard.levels
        .flatMap((level) => level.requirements)
        .filter((requirement) => requirement.category === "key-capability" && Boolean(requirement.groupCode || requirement.code))
        .slice(0, 800)
        .map((requirement) => ({
          category: "key-capability" as const,
          groupCode: requirement.groupCode ?? "",
          code: requirement.code ?? "",
          dimension: requirement.dimension,
          name: requirement.name ?? "",
        }));
      return requirements.length ? [{ position: standard.position, requirements }] : [];
    });
}

function groupSequence(
  positionPrefix: string,
  capabilityPrefix: string,
  preferredSequence: string,
  dimensionKey: string,
  dimensionByGroupCode: Map<string, string>,
) {
  const preferred = /^\d{2}$/.test(preferredSequence) ? Number(preferredSequence) : 1;
  for (let offset = 0; offset < 99; offset += 1) {
    const sequence = ((preferred - 1 + offset) % 99) + 1;
    const candidate = `${positionPrefix}-${capabilityPrefix}-${String(sequence).padStart(2, "0")}`;
    const owner = dimensionByGroupCode.get(candidate.toUpperCase());
    if (!owner || owner === dimensionKey) return candidate;
  }
  return `${positionPrefix}-${capabilityPrefix}-99`;
}

/**
 * Completes only missing capability codes. Supplied/manual codes are preserved byte-for-byte.
 * Existing codes from the same position win, then capability segments from other positions are reused.
 */
export function completeQualificationCapabilityCodes(
  standard: QualificationStandard,
  rawReferences: unknown,
): QualificationStandard {
  const references = positionReferences(rawReferences);
  const currentPositionKey = labelKey(standard.position);
  const samePositionRequirements = references
    .filter((reference) => labelKey(reference.position) === currentPositionKey)
    .flatMap((reference) => reference.requirements);
  const allReferenceRequirements = references.flatMap((reference) => reference.requirements);

  const samePositionGroupByDimension = new Map<string, string>();
  const samePositionItemByName = new Map<string, string>();
  const globalCapabilityPartsByDimension = new Map<string, Pick<GroupCodeParts, "capability" | "sequence">>();
  const dimensionByGroupCode = new Map<string, string>();
  const usedItemCodes = new Set<string>();

  for (const requirement of allReferenceRequirements) {
    const dimensionKey = labelKey(requirement.dimension);
    const groupCode = cleanText(requirement.groupCode) || groupCodeFromItemCode(cleanText(requirement.code));
    const parts = parseGroupCode(groupCode);
    if (parts && dimensionKey) {
      if (!globalCapabilityPartsByDimension.has(dimensionKey)) {
        globalCapabilityPartsByDimension.set(dimensionKey, { capability: parts.capability, sequence: parts.sequence });
      }
      if (!dimensionByGroupCode.has(groupCode.toUpperCase())) dimensionByGroupCode.set(groupCode.toUpperCase(), dimensionKey);
    }
    if (requirement.code) usedItemCodes.add(requirement.code.toUpperCase());
  }

  for (const requirement of samePositionRequirements) {
    const dimensionKey = labelKey(requirement.dimension);
    const nameKey = labelKey(requirement.name);
    const groupCode = cleanText(requirement.groupCode) || groupCodeFromItemCode(cleanText(requirement.code));
    if (dimensionKey && groupCode && !samePositionGroupByDimension.has(dimensionKey)) {
      samePositionGroupByDimension.set(dimensionKey, groupCode);
    }
    if (dimensionKey && nameKey && requirement.code && !samePositionItemByName.has(`${dimensionKey}|${nameKey}`)) {
      samePositionItemByName.set(`${dimensionKey}|${nameKey}`, requirement.code);
    }
  }

  for (const level of standard.levels) {
    for (const requirement of level.requirements) {
      if (requirement.category !== "key-capability") continue;
      const dimensionKey = labelKey(requirement.dimension);
      const suppliedGroupCode = cleanText(requirement.groupCode) || groupCodeFromItemCode(cleanText(requirement.code));
      if (suppliedGroupCode && dimensionKey && !dimensionByGroupCode.has(suppliedGroupCode.toUpperCase())) {
        dimensionByGroupCode.set(suppliedGroupCode.toUpperCase(), dimensionKey);
      }
      if (requirement.code) usedItemCodes.add(requirement.code.toUpperCase());
    }
  }

  const referencedPositionPrefixes = samePositionRequirements.flatMap((requirement) => {
    const groupCode = cleanText(requirement.groupCode) || groupCodeFromItemCode(cleanText(requirement.code));
    const parts = parseGroupCode(groupCode);
    return parts ? [parts.position] : [];
  });
  const positionPrefix = mostFrequent(referencedPositionPrefixes) || abbreviation(standard.position, "position");
  const assignedGroupByDimension = new Map<string, string>();
  const assignedItemByName = new Map<string, string>();

  return {
    ...standard,
    levels: standard.levels.map((level) => ({
      ...level,
      requirements: level.requirements.map((requirement) => {
        if (requirement.category !== "key-capability") return requirement;

        const dimensionKey = labelKey(requirement.dimension);
        const nameKey = labelKey(requirement.name);
        const suppliedCode = cleanText(requirement.code);
        const inferredGroupCode = groupCodeFromItemCode(suppliedCode);
        let groupCode = cleanText(requirement.groupCode) || inferredGroupCode;

        if (!groupCode) {
          groupCode = samePositionGroupByDimension.get(dimensionKey)
            ?? assignedGroupByDimension.get(dimensionKey)
            ?? "";
        }
        if (!groupCode) {
          const globalParts = globalCapabilityPartsByDimension.get(dimensionKey);
          const capabilityPrefix = globalParts?.capability || abbreviation(requirement.dimension, "capability");
          groupCode = groupSequence(
            positionPrefix,
            capabilityPrefix,
            globalParts?.sequence ?? "01",
            dimensionKey,
            dimensionByGroupCode,
          );
        }

        if (dimensionKey && !assignedGroupByDimension.has(dimensionKey)) assignedGroupByDimension.set(dimensionKey, groupCode);
        if (dimensionKey && !dimensionByGroupCode.has(groupCode.toUpperCase())) dimensionByGroupCode.set(groupCode.toUpperCase(), dimensionKey);

        let code = suppliedCode;
        const itemKey = `${dimensionKey}|${nameKey}`;
        if (!code) {
          const referencedCode = samePositionItemByName.get(itemKey);
          const assignedCode = assignedItemByName.get(itemKey);
          code = referencedCode && groupCodeFromItemCode(referencedCode).toUpperCase() === groupCode.toUpperCase()
            ? referencedCode
            : assignedCode && groupCodeFromItemCode(assignedCode).toUpperCase() === groupCode.toUpperCase()
              ? assignedCode
              : nextItemCode(groupCode, usedItemCodes);
        }
        if (nameKey && !assignedItemByName.has(itemKey)) assignedItemByName.set(itemKey, code);
        usedItemCodes.add(code.toUpperCase());

        return { ...requirement, groupCode, code };
      }),
    })),
  };
}
