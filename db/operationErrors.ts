import { DomainError } from "../lib/server/httpErrors";

export class OperationConflictError extends DomainError {
  constructor() {
    super({ code: "OPERATIONS_CONFLICT", status: 409, publicMessage: "这项工作已被其他成员更新，请刷新后重试。", reasonCode: "operation_version_conflict" });
    this.name = "OperationConflictError";
  }
}

export function operationAccessDenied() {
  return new DomainError({ code: "OPERATIONS_ACCESS_DENIED", status: 403, publicMessage: "无法访问指定的运营对象。", reasonCode: "current_operation_access_denied" });
}
