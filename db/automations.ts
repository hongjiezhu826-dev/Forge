// Stable facade; each execution boundary owns explicit enterprise checks.
export { listAutomations } from "./operationReadModels";
export { evaluateAutomationEvent, materializeAutomationCandidates } from "./automationCandidates";
export { materializeAllAutomationCandidates } from "./automationSystem";
export { createAutomationRule, updateAutomationRule, manageAutomationRun, type AutomationTrigger, type AutomationAction } from "./automationManagement";
export { claimAutomationRun, completeAutomationRun, type AutomationExecutionCapability } from "./automationExecution";
