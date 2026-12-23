import { logServerEvent } from "./safeLogger";

export type DomainErrorInput = {
  code: string;
  status: number;
  publicMessage: string;
  reasonCode: string;
};

export class DomainError extends Error {
  readonly code: string;
  readonly status: number;
  readonly publicMessage: string;
  readonly reasonCode: string;

  constructor(input: DomainErrorInput) {
    super(input.publicMessage);
    this.name = "DomainError";
    this.code = input.code;
    this.status = input.status;
    this.publicMessage = input.publicMessage;
    this.reasonCode = input.reasonCode;
  }
}

const EXPECTED_HTTP_ERRORS = {
  invalid_request: {
    code: "INVALID_REQUEST",
    status: 400,
    publicMessage: "请求内容无效。",
    reasonCode: "invalid_request",
  },
  access_denied: {
    code: "ACCESS_DENIED",
    status: 403,
    publicMessage: "当前账号无权执行此操作。",
    reasonCode: "access_denied",
  },
  resource_not_found: {
    code: "RESOURCE_NOT_FOUND",
    status: 404,
    publicMessage: "请求的资源不存在或不可访问。",
    reasonCode: "resource_not_found",
  },
  state_conflict: {
    code: "STATE_CONFLICT",
    status: 409,
    publicMessage: "请求状态已发生变化，请刷新后重试。",
    reasonCode: "state_conflict",
  },
  payload_too_large: {
    code: "PAYLOAD_TOO_LARGE",
    status: 413,
    publicMessage: "请求内容过大。",
    reasonCode: "payload_too_large",
  },
} as const satisfies Record<string, DomainErrorInput>;

export type ExpectedHttpErrorKind = keyof typeof EXPECTED_HTTP_ERRORS;

export class ExpectedHttpError extends DomainError {
  readonly kind: ExpectedHttpErrorKind;

  constructor(kind: ExpectedHttpErrorKind) {
    super(EXPECTED_HTTP_ERRORS[kind]);
    this.name = "ExpectedHttpError";
    this.kind = kind;
  }
}

export function expectedHttpError(kind: ExpectedHttpErrorKind): ExpectedHttpError {
  return new ExpectedHttpError(kind);
}

export class UnexpectedDomainError extends Error {
  constructor() {
    super("Unexpected domain failure");
    this.name = "UnexpectedDomainError";
  }
}

export function unexpectedDomainError(): UnexpectedDomainError {
  return new UnexpectedDomainError();
}

export function expectedErrorResponse(input: {
  request: Request;
  route: string;
  kind: ExpectedHttpErrorKind;
}): Response {
  return errorResponse({
    request: input.request,
    route: input.route,
    error: expectedHttpError(input.kind),
    fallbackCode: "REQUEST_FAILED",
    fallbackMessage: "请求无法完成。",
  });
}

export function requestCorrelationId(request: Request): string {
  const supplied = request.headers.get("x-request-id")?.trim() ?? "";
  return /^[A-Za-z0-9._:-]{8,128}$/u.test(supplied) ? supplied : crypto.randomUUID();
}

export function errorResponse(input: {
  request: Request;
  route: string;
  error: unknown;
  fallbackCode: string;
  fallbackMessage: string;
}): Response {
  const requestId = requestCorrelationId(input.request);
  const domainError = input.error instanceof DomainError ? input.error : null;
  const status = domainError?.status ?? 500;
  const code = domainError?.code ?? input.fallbackCode;
  const message = domainError?.publicMessage ?? input.fallbackMessage;
  logServerEvent(status >= 500 ? "error" : "warn", {
    event: "http.request.failed",
    requestId,
    route: input.route,
    status,
    outcome: "failed",
    reasonCode: domainError?.reasonCode ?? input.fallbackCode.toLowerCase(),
    errorName: domainError ? "DomainError" : "UnknownError",
  });
  return Response.json(
    { code, error: message, requestId },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}
