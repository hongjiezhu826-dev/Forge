export class AiApplyVersionConflictError extends Error {
  constructor(message = 'AI apply target version changed') {
    super(message);
    this.name = 'AiApplyVersionConflictError';
  }
}
