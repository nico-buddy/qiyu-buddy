/**
 * Error model.
 *
 * Exit codes follow the other buddies (dbb / pdsb / jirab):
 *   0 ok / 1 upstream or business failure / 2 config or usage / 4 timeout or network
 */

export type ErrorCode =
  | "USAGE"
  | "CONFIG"
  | "PERMISSION"
  | "AUTH"
  | "UPSTREAM"
  | "TIMEOUT"
  | "NETWORK"
  | "UNKNOWN";

export const EXIT_CODES: Record<ErrorCode, number> = {
  USAGE: 2,
  CONFIG: 2,
  // Local policy refusal, distinct from remote business failures (1).
  PERMISSION: 3,
  AUTH: 1,
  UPSTREAM: 1,
  TIMEOUT: 4,
  NETWORK: 4,
  UNKNOWN: 1,
};

export interface UpstreamDetail {
  httpStatus?: number;
  apiCode?: number | string;
  apiMessage?: string;
  uri?: string;
}

export class QiyuError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly detail?: Record<string, unknown>
  ) {
    super(message);
    this.name = "QiyuError";
  }
}

export class UsageError extends QiyuError {
  constructor(message: string) {
    super("USAGE", message);
    this.name = "UsageError";
  }
}

export class ParamError extends QiyuError {
  constructor(message: string) {
    super("USAGE", message);
    this.name = "ParamError";
  }
}

export class ConfigError extends QiyuError {
  constructor(message: string, detail?: Record<string, unknown>) {
    super("CONFIG", message, detail);
    this.name = "ConfigError";
  }
}

export class PermissionError extends QiyuError {
  constructor(message: string, detail?: Record<string, unknown>) {
    super("PERMISSION", message, detail);
    this.name = "PermissionError";
  }
}

export class AuthError extends QiyuError {
  constructor(message: string, detail?: Record<string, unknown>) {
    super("AUTH", message, detail);
    this.name = "AuthError";
  }
}

export class UpstreamError extends QiyuError {
  constructor(
    message: string,
    public readonly upstream: UpstreamDetail
  ) {
    super("UPSTREAM", message, { upstream });
    this.name = "UpstreamError";
  }
}

export class TimeoutError extends QiyuError {
  constructor(message: string) {
    super("TIMEOUT", message);
    this.name = "TimeoutError";
  }
}

export class NetworkError extends QiyuError {
  constructor(message: string) {
    super("NETWORK", message);
    this.name = "NetworkError";
  }
}

/** Best-effort human-readable message for unknown thrown values. */
export function describeError(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === "object") {
    const value = err as { message?: unknown; code?: unknown };
    if (typeof value.message === "string" && value.message) return value.message;
    if (typeof value.code === "string" && value.code) return value.code;
  }
  return String(err);
}

export function exitCodeFor(err: unknown): number {
  if (err instanceof QiyuError) return EXIT_CODES[err.code];
  return EXIT_CODES.UNKNOWN;
}
