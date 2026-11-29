import type { ResolvedConfig, ResolvedProfile } from "../config/config";
import { ParamError } from "../errors";
import type { QiyuClientLike } from "../qiyu/client";
import type { WecallClientLike } from "../qiyu/wecall";

export interface CliFlags {
  /** Dynamic per-command flags are declared in commands/api.ts. */
  [key: string]: string | boolean | undefined;
  profile?: string;
  config?: string;
  format?: string;
  status?: string;
  grep?: string;
  columns?: string;
  timeout?: string;
  help?: boolean;
  version?: boolean;
}

export interface CommandContext {
  config: ResolvedConfig;
  profile: ResolvedProfile;
  client: QiyuClientLike;
  wecall: WecallClientLike;
  env: NodeJS.ProcessEnv;
  cwd: string;
  flags: CliFlags;
  stderr: NodeJS.WritableStream;
}

export interface CommandResult {
  action: string;
  data: unknown;
  warnings?: string[];
}

export function parseIntFlag(
  value: string | undefined,
  name: string,
  options: { min?: number } = {}
): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || (options.min !== undefined && parsed < options.min)) {
    throw new ParamError(
      `${name} 必须是${options.min !== undefined ? ` >= ${options.min} 的` : ""}整数（当前 ${value}）`
    );
  }
  return parsed;
}

export function parseColumns(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const columns = value
    .split(",")
    .map((column) => column.trim())
    .filter(Boolean);
  if (columns.length === 0) {
    throw new ParamError("--columns 不能为空");
  }
  return columns;
}

export function projectColumns(
  row: Record<string, unknown>,
  columns: string[] | undefined
): Record<string, unknown> {
  if (!columns) return row;
  const out: Record<string, unknown> = {};
  for (const column of columns) {
    out[column] = row[column] ?? "";
  }
  return out;
}
