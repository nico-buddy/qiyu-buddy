import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { ConfigError } from "../errors";
import {
  parsePermissions,
  type RawPermissions,
  type ResolvedPermissions,
} from "../permissions";

export type OutputFormat = "auto" | "table" | "json";

export const OUTPUT_FORMATS: readonly OutputFormat[] = ["auto", "table", "json"];

export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_COL_WIDTH = 60;

export interface RawProfile {
  baseUrl: string;
  appKey?: string;
  /** Name of an env var holding the appKey; takes precedence over `appKey`. */
  appKeyEnv?: string;
  appSecret?: string;
  /** Name of an env var holding the appSecret; takes precedence over `appSecret`. */
  appSecretEnv?: string;
  timeoutMs?: number;
  /** Read/write policy for this environment. Defaults to readonly. */
  permissions?: RawPermissions;
}

export interface RawConfig {
  defaultProfile?: string;
  profiles: Record<string, RawProfile>;
  output?: {
    format?: OutputFormat;
    maxColWidth?: number;
  };
  timeoutMs?: number;
}

export interface ResolvedConfig {
  configPath: string;
  defaultProfile?: string;
  profiles: Record<string, RawProfile>;
  output: {
    format: OutputFormat;
    maxColWidth: number;
  };
  timeoutMs: number;
}

export interface ResolvedProfile {
  name: string;
  baseUrl: string;
  host: string;
  appKey: string;
  appSecret: string;
  appKeySource: string;
  appSecretSource: string;
  timeoutMs: number;
  permissions: ResolvedPermissions;
}

export interface LoadConfigOptions {
  configPath?: string;
  env: NodeJS.ProcessEnv;
  cwd: string;
  homeDir?: string;
  platform?: NodeJS.Platform;
}

export function expandHome(value: string, homeDir: string): string {
  if (value === "~") return homeDir;
  if (value.startsWith("~/") || value.startsWith("~\\")) {
    return path.join(homeDir, value.slice(2));
  }
  return value;
}

export function candidateConfigPaths(
  cwd: string,
  homeDir: string,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env
): string[] {
  const userConfig =
    platform === "win32"
      ? path.join(
          env.APPDATA ?? path.join(homeDir, "AppData", "Roaming"),
          "qiyub",
          "config.json"
        )
      : path.join(
          env.XDG_CONFIG_HOME ?? path.join(homeDir, ".config"),
          "qiyub",
          "config.json"
        );
  // Fallback so a linked global `qiyub` works from any directory.
  // 单文件 bundle 的 __dirname 是 <pkg>/dist，tsc 产物也是 <repo>/dist。
  // 两者向上一级才是包/仓库根，原先向上两级会跳到 node_modules/ 导致找不到配置。
  const packageConfig = path.resolve(__dirname, "../qiyub.config.json");
  return [path.join(cwd, "qiyub.config.json"), packageConfig, userConfig];
}

/** Minimal .env loader: never overrides variables that are already set. */
export function loadDotEnv(cwd: string, env: NodeJS.ProcessEnv): void {
  const file = path.join(cwd, ".env");
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return;
  }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!key || env[key] !== undefined) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
}

function isOutputFormat(value: unknown): value is OutputFormat {
  return typeof value === "string" && (OUTPUT_FORMATS as readonly string[]).includes(value);
}

function asString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new ConfigError(`${field} 必须是字符串`);
  }
  return value;
}

function toPositiveInteger(value: unknown, field: string): number | undefined {
  if (value === undefined) return undefined;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ConfigError(`${field} 必须是正整数（当前 ${JSON.stringify(value)}）`);
  }
  return parsed;
}

function parseJsonConfig(configPath: string): RawConfig {
  let text: string;
  try {
    text = fs.readFileSync(configPath, "utf8");
  } catch (err) {
    throw new ConfigError(
      `无法读取配置文件 ${configPath}: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new ConfigError(
      `配置文件不是合法 JSON ${configPath}: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ConfigError(`配置文件结构异常 ${configPath}`);
  }

  const config = raw as RawConfig;
  if (!config.profiles || typeof config.profiles !== "object" || Array.isArray(config.profiles)) {
    throw new ConfigError(`配置文件缺少 profiles 段 ${configPath}`);
  }
  const names = Object.keys(config.profiles);
  if (names.length === 0) {
    throw new ConfigError(`配置文件 profiles 为空 ${configPath}`);
  }

  for (const [name, profile] of Object.entries(config.profiles)) {
    if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
      throw new ConfigError(`profiles.${name} 不是对象`);
    }
    if (typeof profile.baseUrl !== "string" || profile.baseUrl.trim() === "") {
      throw new ConfigError(`profiles.${name}.baseUrl 必须配置`);
    }
    asString(profile.appKey, `profiles.${name}.appKey`);
    asString(profile.appKeyEnv, `profiles.${name}.appKeyEnv`);
    asString(profile.appSecret, `profiles.${name}.appSecret`);
    asString(profile.appSecretEnv, `profiles.${name}.appSecretEnv`);
    toPositiveInteger(profile.timeoutMs, `profiles.${name}.timeoutMs`);
    parsePermissions(profile.permissions, `profiles.${name}.permissions`);
  }

  if (config.defaultProfile !== undefined && typeof config.defaultProfile !== "string") {
    throw new ConfigError("defaultProfile 必须是字符串");
  }
  toPositiveInteger(config.timeoutMs, "timeoutMs");

  if (config.output !== undefined) {
    if (config.output === null || typeof config.output !== "object" || Array.isArray(config.output)) {
      throw new ConfigError("output 必须是对象");
    }
    if (config.output.format !== undefined && !isOutputFormat(config.output.format)) {
      throw new ConfigError(`output.format 只能是 ${OUTPUT_FORMATS.join("|")}`);
    }
    toPositiveInteger(config.output.maxColWidth, "output.maxColWidth");
  }

  return config;
}

export function loadConfig(options: LoadConfigOptions): ResolvedConfig {
  const homeDir = options.homeDir ?? os.homedir();
  const platform = options.platform ?? process.platform;
  const explicit = options.configPath ?? options.env.QIYUB_CONFIG;
  const candidates = explicit
    ? [expandHome(explicit, homeDir)]
    : candidateConfigPaths(options.cwd, homeDir, platform, options.env);

  const configPath = candidates.find((candidate) => fs.existsSync(candidate));
  if (!configPath) {
    throw new ConfigError(
      explicit
        ? `指定的配置文件不存在: ${candidates[0]}`
        : "找不到配置文件。把 qiyub.config.example.json 复制为 qiyub.config.json，" +
            "或用 --config / QIYUB_CONFIG 指定路径"
    );
  }

  const config = parseJsonConfig(configPath);
  return {
    configPath,
    defaultProfile: config.defaultProfile,
    profiles: config.profiles,
    output: {
      format: config.output?.format ?? "auto",
      maxColWidth: config.output?.maxColWidth ?? DEFAULT_MAX_COL_WIDTH,
    },
    timeoutMs: config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };
}

export function pickProfileName(config: ResolvedConfig, requested?: string): string {
  if (requested) {
    if (!config.profiles[requested]) {
      throw new ConfigError(
        `未知 profile "${requested}"，可用：${Object.keys(config.profiles).join(", ")}`
      );
    }
    return requested;
  }
  if (config.defaultProfile) {
    if (!config.profiles[config.defaultProfile]) {
      throw new ConfigError(
        `defaultProfile "${config.defaultProfile}" 不在 profiles 中`
      );
    }
    return config.defaultProfile;
  }
  const names = Object.keys(config.profiles);
  if (names.length === 1) return names[0] as string;
  throw new ConfigError(
    `配置了多个 profile，请用 --profile 指定（可用：${names.join(", ")}）`
  );
}

interface PickedSecret {
  value: string;
  source: string;
}

function pickCredential(
  env: NodeJS.ProcessEnv,
  inline: string | undefined,
  envName: string | undefined,
  globalEnvName: string,
  field: string,
  profileName: string
): PickedSecret {
  const globalValue = env[globalEnvName];
  if (globalValue && globalValue.trim() !== "") {
    return { value: globalValue.trim(), source: `env:${globalEnvName}` };
  }
  if (envName) {
    const value = env[envName];
    if (value === undefined || value.trim() === "") {
      throw new ConfigError(
        `profiles.${profileName}.${field} 引用的环境变量 ${envName} 为空`
      );
    }
    return { value: value.trim(), source: `env:${envName}` };
  }
  if (inline && inline.trim() !== "") {
    return { value: inline.trim(), source: "config" };
  }
  throw new ConfigError(
    `profiles.${profileName} 缺少 ${field}（或 ${field}Env / ${globalEnvName}）`
  );
}

export function resolveProfile(
  config: ResolvedConfig,
  name: string,
  env: NodeJS.ProcessEnv
): ResolvedProfile {
  const raw = config.profiles[name];
  if (!raw) {
    throw new ConfigError(`未知 profile "${name}"`);
  }

  const baseUrl = raw.baseUrl.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new ConfigError(`profiles.${name}.baseUrl 不是合法 URL: ${raw.baseUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ConfigError(`profiles.${name}.baseUrl 必须是 http/https`);
  }

  const appKey = pickCredential(
    env,
    raw.appKey,
    raw.appKeyEnv,
    "QIYUB_APP_KEY",
    "appKey",
    name
  );
  const appSecret = pickCredential(
    env,
    raw.appSecret,
    raw.appSecretEnv,
    "QIYUB_APP_SECRET",
    "appSecret",
    name
  );

  return {
    name,
    baseUrl,
    host: parsed.host,
    appKey: appKey.value,
    appSecret: appSecret.value,
    appKeySource: appKey.source,
    appSecretSource: appSecret.source,
    timeoutMs: raw.timeoutMs ?? config.timeoutMs,
    permissions: parsePermissions(raw.permissions, `profiles.${name}.permissions`),
  };
}

export function isOutputFormatValue(value: string): value is OutputFormat {
  return isOutputFormat(value);
}

/** Show only the head and tail of a credential. */
export function maskSecret(value: string): string {
  if (value.length <= 8) return "*".repeat(value.length);
  return `${value.slice(0, 4)}${"*".repeat(Math.max(4, value.length - 8))}${value.slice(-4)}`;
}
