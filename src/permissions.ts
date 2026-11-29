import { ConfigError, PermissionError } from "./errors";

/** Every CLI operation is one of these two kinds. */
export type Access = "read" | "write";

/** Profile-level policy. `readonly` is the safe default. */
export type AccessMode = "readonly" | "readwrite";

export interface OperationRef {
  id: string;
  access: Access;
}

export interface RawPermissions {
  mode?: AccessMode;
  allow?: string[];
  deny?: string[];
}

export interface ResolvedPermissions {
  mode: AccessMode;
  allow: string[];
  deny: string[];
  /** False when the profile has no `permissions` block (defaults apply). */
  configured: boolean;
}

export const DEFAULT_PERMISSIONS: ResolvedPermissions = {
  mode: "readonly",
  allow: [],
  deny: [],
  configured: false,
};

const ACCESS_MODES: readonly AccessMode[] = ["readonly", "readwrite"];
const PATTERN_RE = /^[A-Za-z0-9_*.:-]+$/;

function parsePatternList(value: unknown, field: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new ConfigError(`${field} 必须是字符串数组`);
  }
  return value.map((item, index) => {
    if (typeof item !== "string" || item.trim() === "") {
      throw new ConfigError(`${field}[${index}] 必须是非空字符串`);
    }
    const pattern = item.trim().toLowerCase();
    if (!PATTERN_RE.test(pattern)) {
      throw new ConfigError(`${field}[${index}] 不是合法的操作模式: ${pattern}`);
    }
    return pattern;
  });
}

/** Parse and validate a profile's `permissions` block. */
export function parsePermissions(
  value: unknown,
  field = "permissions"
): ResolvedPermissions {
  if (value === undefined) return { ...DEFAULT_PERMISSIONS, allow: [], deny: [] };
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new ConfigError(`${field} 必须是对象`);
  }

  const raw = value as RawPermissions;
  let mode: AccessMode = "readonly";
  if (raw.mode !== undefined) {
    if (typeof raw.mode !== "string" || !ACCESS_MODES.includes(raw.mode as AccessMode)) {
      throw new ConfigError(`${field}.mode 只能是 readonly|readwrite`);
    }
    mode = raw.mode as AccessMode;
  }

  return {
    mode,
    allow: parsePatternList(raw.allow, `${field}.allow`),
    deny: parsePatternList(raw.deny, `${field}.deny`),
    configured: true,
  };
}

/**
 * Pattern syntax:
 *   `*` / `read` / `write` / `read.*` / `write.*`
 *   `ticket.*`              all operations in a command group
 *   `ticket.create`         one exact operation
 */
export function matchesPermissionPattern(
  pattern: string,
  operation: OperationRef
): boolean {
  // Patterns are normalized at parse time; normalize again here so direct
  // callers cannot silently disable a deny rule by using uppercase.
  const normalized = pattern.trim().toLowerCase();
  if (normalized === "*") return true;
  if (normalized === "read" || normalized === "read:*") return operation.access === "read";
  if (normalized === "write" || normalized === "write:*") return operation.access === "write";
  if (normalized === `${operation.access}.*` || normalized === `${operation.access}:*`) {
    return true;
  }
  if (normalized.endsWith(".*") || normalized.endsWith(":*")) {
    const prefix = normalized.slice(0, -2);
    return operation.id.startsWith(`${prefix}.`);
  }
  return normalized === operation.id;
}

/**
 * Fail before any request is made. Deny always wins; `readonly` blocks every
 * write regardless of `allow`, so an operator cannot accidentally open writes
 * by copying a permissive allow-list into a production profile.
 */
export function assertPermission(
  permissions: ResolvedPermissions,
  operation: OperationRef,
  profileName: string
): void {
  if (permissions.deny.some((pattern) => matchesPermissionPattern(pattern, operation))) {
    throw new PermissionError(
      `profile "${profileName}" 禁止操作 ${operation.id}（permissions.deny）`,
      { operation: operation.id, access: operation.access, policy: "deny" }
    );
  }

  if (permissions.mode === "readonly" && operation.access === "write") {
    throw new PermissionError(
      `profile "${profileName}" 为只读模式，禁止执行写操作 ${operation.id}。` +
        `如需开放，请设置 profiles.${profileName}.permissions.mode = "readwrite"`,
      { operation: operation.id, access: operation.access, policy: "readonly" }
    );
  }

  if (
    permissions.allow.length > 0 &&
    !permissions.allow.some((pattern) => matchesPermissionPattern(pattern, operation))
  ) {
    throw new PermissionError(
      `profile "${profileName}" 的 permissions.allow 未包含操作 ${operation.id}`,
      { operation: operation.id, access: operation.access, policy: "allow" }
    );
  }
}

export function describePermissions(permissions: ResolvedPermissions): string {
  const parts: string[] = [permissions.mode];
  if (permissions.allow.length > 0) parts.push(`allow=${permissions.allow.join(",")}`);
  if (permissions.deny.length > 0) parts.push(`deny=${permissions.deny.join(",")}`);
  return parts.join(" ");
}
