export type Verdict = 'closed' | 'partial' | 'no_matching_change' | 'insufficient';
export type Coverage = { extraction: 'complete'|'partial'|'unsupported'; totalBlocks: number; submittedBlockIds: string[]; omittedReasons: string[] };
export type EvidenceBlock = { id: string; kind: 'text'|'cell-value'|'cell-formula'|'number-format'; oldLocation: string; newLocation: string; before: string; after: string };
export type ParsedDocument = { format: 'txt'|'csv'|'docx'|'xlsx'|'pdf'; units: Array<{location:string; kind:EvidenceBlock['kind']; text:string}>; extraction: Coverage['extraction']; omittedReasons:string[] };
export type DiffResult = { blocks: EvidenceBlock[]; coverage: Coverage; baselineSha256:string; targetSha256:string; parserVersion:string; diffVersion:string };
export type DiffFile = { name:string; buffer:ArrayBuffer };
export type DiffProgress = { stage:string; completed:number; total:number };
