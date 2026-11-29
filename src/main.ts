import os from "node:os";
import { parseArgs, type ParseArgsConfig } from "node:util";

import {
  API_COMMANDS,
  API_FLAG_NAMES,
  commandHelp,
  resolveOperation,
  runApiCommand,
} from "./commands/api";
import { runDoctorCommand } from "./commands/doctor";
import { runTemplateCommand } from "./commands/template";
import {
  parseIntFlag,
  type CliFlags,
  type CommandContext,
  type CommandResult,
} from "./commands/types";
import {
  isOutputFormatValue,
  loadConfig,
  loadDotEnv,
  pickProfileName,
  resolveProfile,
  type OutputFormat,
  type ResolvedConfig,
  type ResolvedProfile,
} from "./config/config";
import {
  describeError,
  exitCodeFor,
  QiyuError,
  UpstreamError,
  UsageError,
} from "./errors";
import {
  resolveFormat,
  type ErrorEnvelope,
  type ResolvedFormat,
  type SuccessEnvelope,
} from "./output/envelope";
import { renderError, renderSuccess } from "./output/format";
import { assertPermission } from "./permissions";
import { QiyuClient, type QiyuClientLike } from "./qiyu/client";
import { WecallClient, type WecallClientLike } from "./qiyu/wecall";
import { VERSION } from "./version";

const COMMANDS = new Set(["template", "doctor", ...Object.keys(API_COMMANDS)]);
const GLOBAL_FLAGS = new Set([
  "profile",
  "config",
  "format",
  "status",
  "grep",
  "columns",
  "timeout",
  "help",
  "version",
  ...API_FLAG_NAMES,
]);

export interface CliDeps {
  stdout?: NodeJS.WritableStream;
  stderr?: NodeJS.WritableStream;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  homeDir?: string;
  stdoutIsTTY?: boolean;
  clientFactory?: (profile: ResolvedProfile) => QiyuClientLike;
  wecallClientFactory?: (profile: ResolvedProfile) => WecallClientLike;
}

interface ParsedCli {
  values: CliFlags;
  positionals: string[];
}

function parseCliArgs(argv: string[]): ParsedCli {
  const options: NonNullable<ParseArgsConfig["options"]> = {
    help: { type: "boolean", short: "h" },
    version: { type: "boolean", short: "v" },
  };
  for (const name of GLOBAL_FLAGS) {
    if (name === "help" || name === "version") continue;
    options[name] = { type: "string" };
  }
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options,
    });
    return { values: values as CliFlags, positionals };
  } catch (err) {
    throw new UsageError(describeError(err));
  }
}

const HELP = (() => {
  const lines = [
    `qiyub ${VERSION} — 七鱼工单模板 CLI / OpenAPI 客户端`,
    "",
    "用法:",
    "  qiyub <命令> <子命令> [参数]",
    "  qiyub <命令> --help          查看该命令支持的子命令",
    "",
    "命令:",
    "  template list|fields         工单模板（读）",
    "  doctor                       配置 / 连通性 / 签名自检（读）",
  ];
  for (const [name, spec] of Object.entries(API_COMMANDS)) {
    lines.push(`  ${name.padEnd(27)} ${spec.summary}`);
  }
  lines.push(
    "",
    "全局参数:",
    "  --profile <name>   选择 profile（默认 defaultProfile / QIYUB_PROFILE）",
    "  --config <path>    指定配置文件（或 QIYUB_CONFIG）",
    "  --format table|json|auto",
    "  --timeout <ms>     覆盖 profile 超时",
    "  -h, --help / -v, --version",
    "",
    "环境变量:",
    "  QIYUB_CONFIG / QIYUB_PROFILE / QIYUB_APP_KEY / QIYUB_APP_SECRET",
    "",
    "权限:",
    "  profile 的 permissions.mode 默认 readonly；写操作必须显式配置 readwrite。",
    "  权限拦截发生在请求发出之前，退出码为 3。",
    "",
    "示例:",
    "  qiyub template list",
    "  qiyub ticket list --staffId 123 --filterId 1",
    "  qiyub ticket create --title 标题 --content 内容 --staffId 123 --uid user1",
    "  qiyub ticket detail 4965636 --format json | jq '.data'",
    "",
    "退出码: 0 成功 / 1 业务或上游失败 / 2 用法或配置错误 / 3 权限拦截 / 4 网络或超时",
    ""
  );
  return lines.join("\n");
})();

function errorEnvelope(
  command: string,
  action: string | undefined,
  profile: string | undefined,
  err: unknown,
  durationMs: number
): ErrorEnvelope {
  const envelope: ErrorEnvelope = {
    ok: false,
    command,
    action,
    profile,
    code: err instanceof QiyuError ? err.code : "UNKNOWN",
    reason: describeError(err),
    durationMs,
  };
  if (err instanceof UpstreamError) envelope.upstream = err.upstream;
  return envelope;
}

function looseAction(command: string, positionals: string[]): string | undefined {
  if (command === "qiyub") return undefined;
  const sub = positionals[1];
  return sub && !sub.startsWith("-") ? `${command}.${sub}` : command;
}

export async function runCli(argv: string[], deps: CliDeps = {}): Promise<number> {
  const started = Date.now();
  const stdout = deps.stdout ?? process.stdout;
  const stderr = deps.stderr ?? process.stderr;
  const env = deps.env ?? process.env;
  const cwd = deps.cwd ?? process.cwd();
  const homeDir = deps.homeDir ?? os.homedir();
  const stdoutIsTTY = deps.stdoutIsTTY ?? Boolean(process.stdout.isTTY);

  let command = "qiyub";
  let values: CliFlags = {};
  let positionals: string[] = [];
  let config: ResolvedConfig | undefined;
  let profile: ResolvedProfile | undefined;
  let format: ResolvedFormat = stdoutIsTTY ? "table" : "json";

  try {
    const parsed = parseCliArgs(argv);
    values = parsed.values;
    positionals = parsed.positionals;

    if (values.version) {
      stdout.write(`qiyub ${VERSION}\n`);
      return 0;
    }
    if (values.help || positionals.length === 0 || positionals[0] === "help") {
      const target = positionals.find((item) => !item.startsWith("-"));
      const detail = values.help && target ? commandHelp(target as string) : "";
      stdout.write(detail || HELP);
      return 0;
    }

    command = positionals[0] as string;
    if (!COMMANDS.has(command)) {
      throw new UsageError(`未知命令 "${command}"（qiyub --help 查看用法）`);
    }
    if (values.format !== undefined && !isOutputFormatValue(values.format)) {
      throw new UsageError("--format 只能是 table|json|auto");
    }
    if (values.format !== undefined && values.format !== "auto") {
      format = values.format;
    }

    loadDotEnv(cwd, env);
    config = loadConfig({
      configPath: values.config,
      env,
      cwd,
      homeDir,
    });
    format = resolveFormat(
      (values.format as OutputFormat | undefined) ?? config.output.format,
      stdoutIsTTY
    );

    const profileName = pickProfileName(config, values.profile ?? env.QIYUB_PROFILE);
    profile = resolveProfile(config, profileName, env);

    const timeoutOverride = parseIntFlag(values.timeout, "--timeout", { min: 1 });
    if (timeoutOverride !== undefined) {
      profile = { ...profile, timeoutMs: timeoutOverride };
    }

    // Gate before constructing clients so a denied command makes zero requests.
    const operation = resolveOperation(command, positionals.slice(1));
    if (operation) {
      assertPermission(profile.permissions, operation, profile.name);
    }

    const client = deps.clientFactory
      ? deps.clientFactory(profile)
      : new QiyuClient(profile);
    const wecall = deps.wecallClientFactory
      ? deps.wecallClientFactory(profile)
      : new WecallClient(profile);
    const ctx: CommandContext = {
      config,
      profile,
      client,
      wecall,
      env,
      cwd,
      flags: values,
      stderr,
    };

    let result: CommandResult;
    switch (command) {
      case "template":
        result = await runTemplateCommand(ctx, positionals.slice(1));
        break;
      case "doctor":
        result = await runDoctorCommand(ctx);
        break;
      default:
        result = await runApiCommand(ctx, command, positionals.slice(1));
    }

    for (const warning of result.warnings ?? []) {
      stderr.write(`warning: ${warning}\n`);
    }

    const envelope: SuccessEnvelope = {
      ok: true,
      command,
      action: result.action,
      profile: profile.name,
      host: profile.host,
      data: result.data,
      warnings: result.warnings && result.warnings.length > 0 ? result.warnings : undefined,
      durationMs: Date.now() - started,
    };

    stdout.write(
      `${renderSuccess(envelope, format, { maxColWidth: config.output.maxColWidth })}\n`
    );
    return 0;
  } catch (err) {
    const durationMs = Date.now() - started;
    const envelope = errorEnvelope(
      command,
      looseAction(command, positionals),
      profile?.name,
      err,
      durationMs
    );

    if (format === "json") {
      stdout.write(`${JSON.stringify(envelope, null, 2)}\n`);
    } else {
      stderr.write(`${renderError(envelope)}\n`);
    }
    return exitCodeFor(err);
  }
}
