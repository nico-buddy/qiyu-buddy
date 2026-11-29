import type { OutputFormat } from "../config/config";
import type { UpstreamDetail } from "../errors";

export type ResolvedFormat = Exclude<OutputFormat, "auto">;

export interface SuccessEnvelope {
  ok: true;
  command: string;
  action?: string;
  profile: string;
  host: string;
  data: unknown;
  warnings?: string[];
  durationMs: number;
}

export interface ErrorEnvelope {
  ok: false;
  command: string;
  action?: string;
  profile?: string;
  code: string;
  reason: string;
  upstream?: UpstreamDetail;
  durationMs: number;
}

export function resolveFormat(
  requested: OutputFormat,
  stdoutIsTTY: boolean
): ResolvedFormat {
  if (requested === "auto") return stdoutIsTTY ? "table" : "json";
  return requested;
}
