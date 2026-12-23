// Context is a model capability; max_tokens controls output only.
export const AI_CONTEXT_TOKENS = 1_000_000;
export const AI_REQUEST_BYTES = 12_000_000;
export const AI_TEXT_CHARACTERS = 4_000_000;

export const DEEPSEEK_MODEL = 'deepseek-flash';

/** @type {(configured?: unknown) => typeof DEEPSEEK_MODEL} */
export const longContextModel = () => DEEPSEEK_MODEL;

/** @param {Record<string, unknown>} body @returns {Record<string, unknown>} */
export function longContextBody(body) {
  return {...body, model: DEEPSEEK_MODEL};
}

/** @param {unknown} input @param {number} standard */
export function contextTimeoutMs(input, standard = 120_000) {
  return (JSON.stringify(input) ?? '').length > 200_000 ? 600_000 : standard;
}
