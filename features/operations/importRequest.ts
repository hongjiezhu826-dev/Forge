export type ControlledImportAttempt = Readonly<{
  body: string;
  idempotencyKey: string;
  key: string;
  request: () => RequestInit;
}>;

export type ControlledImportAttemptOutcome = Readonly<{
  requestSucceeded: boolean;
  refreshSucceeded: boolean;
}>;

export type ControlledImportAttemptCoordinator = Readonly<{
  begin: (payload: Record<string, unknown>) => ControlledImportAttempt;
  settle: (attempt: ControlledImportAttempt, outcome: ControlledImportAttemptOutcome) => void;
}>;

function controlledImportAttemptFromBody(body: string, keyFactory: () => string): ControlledImportAttempt {
  const idempotencyKey = keyFactory().trim();
  if (!/^[A-Za-z0-9._:-]{8,128}$/u.test(idempotencyKey)) {
    throw new Error("Controlled import key factory returned an invalid key");
  }
  return Object.freeze({
    body,
    idempotencyKey,
    key: idempotencyKey,
    request: () => ({
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body,
    }),
  });
}

export function createControlledImportAttempt(
  payload: Record<string, unknown>,
  keyFactory: () => string,
): ControlledImportAttempt {
  const body = JSON.stringify(payload);
  return controlledImportAttemptFromBody(body, keyFactory);
}

export function createControlledImportAttemptCoordinator(
  keyFactory: () => string,
): ControlledImportAttemptCoordinator {
  let activeAttempt: ControlledImportAttempt | null = null;
  return Object.freeze({
    begin(payload: Record<string, unknown>) {
      const body = JSON.stringify(payload);
      if (!activeAttempt || activeAttempt.body !== body) {
        activeAttempt = controlledImportAttemptFromBody(body, keyFactory);
      }
      return activeAttempt;
    },
    settle(attempt: ControlledImportAttempt, outcome: ControlledImportAttemptOutcome) {
      if (activeAttempt === attempt && outcome.requestSucceeded && outcome.refreshSucceeded) {
        activeAttempt = null;
      }
    },
  });
}
