export const DEVELOPMENT_DIMENSIONS = ['learning-transfer','feedback-improvement','reflection-correction','adaptation-experiment','complex-collaboration'] as const;
export type DimensionId = typeof DEVELOPMENT_DIMENSIONS[number];
