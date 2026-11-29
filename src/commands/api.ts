import { ParamError, UsageError } from "../errors";
import type { Access, OperationRef } from "../permissions";
import type { QiyuApiResult } from "../qiyu/client";
import {
  parseIntFlag,
  type CommandContext,
  type CommandResult,
} from "./types";

type ParamKind = "string" | "int" | "json" | "csv" | "ms" | "bool";
type ResponseKind =
  | "auto"
  | "dataJson"
  | "messageId"
  | "messageStatus"
  | "messageJson"
  | "messageKey"
  | "messageLink"
  | "plain";

interface ApiParam {
  flag: string;
  /** CLI aliases that map to the same body field. */
  aliases?: string[];
  /** Body field name. Defaults to `flag`. */
  field?: string;
  kind: ParamKind;
  required?: boolean;
  default?: unknown;
}

interface ApiPositional {
  name: string;
  field: string;
  kind?: "string" | "int";
  required?: boolean;
}

export interface ApiOperation {
  id: string;
  access: Access;
  path: string;
  summary: string;
  params?: ApiParam[];
  positionals?: ApiPositional[];
  /** Merge `--data '<json object>'` into the request body. */
  allowData?: boolean;
  /** Cross-field validation, mirroring the SDK's validate(). */
  validate?: (body: Record<string, unknown>) => void;
  response?: ResponseKind;
  client?: "default" | "wecall";
}

interface ApiCommand {
  summary: string;
  ops: Record<string, ApiOperation>;
  aliases?: Record<string, string>;
}

const statParams: ApiParam[] = [
  { flag: "model", kind: "int" },
  { flag: "page", kind: "int" },
  { flag: "pageSize", kind: "int" },
  { flag: "startTime", kind: "ms" },
  { flag: "endTime", kind: "ms" },
  { flag: "staffGroupList", kind: "csv" },
  { flag: "staffIdList", kind: "csv" },
];

function requireOneOf(body: Record<string, unknown>, fields: string[], label: string): void {
  const present = fields.filter((field) => body[field] !== undefined);
  if (present.length === 0) {
    throw new ParamError(`必须提供 ${label}：${fields.map((f) => `--${f}`).join(" / ")}`);
  }
}

/**
 * Endpoint paths and field names are copied verbatim from the PHP SDK.
 * Do not "fix" apparent typos such as `staffworklod` or `importCustomerWhitResult`.
 */
export const API_COMMANDS: Record<string, ApiCommand> = {
  ticket: {
    summary: "工单（列表/详情/日志/筛选/模板字段/创建/修改/完成/转派）",
    aliases: { ls: "list", show: "detail", new: "create", edit: "modify", close: "finish" },
    ops: {
      list: {
        id: "ticket.list",
        access: "read",
        path: "v2/ticket/list",
        summary: "查询工单列表",
        params: [
          { flag: "staffId", kind: "int", required: true },
          { flag: "filterId", kind: "int", required: true },
          { flag: "limit", kind: "int" },
          { flag: "offset", kind: "int" },
          { flag: "sortBy", kind: "string" },
          { flag: "order", kind: "string" },
        ],
      },
      detail: {
        id: "ticket.detail",
        access: "read",
        path: "v2/ticket/new/detail",
        summary: "工单详情",
        positionals: [{ name: "ticketId", field: "ticketId", kind: "int", required: true }],
      },
      log: {
        id: "ticket.log",
        access: "read",
        path: "v2/ticket/log",
        summary: "工单操作日志",
        positionals: [{ name: "ticketId", field: "ticketId", kind: "int", required: true }],
      },
      filters: {
        id: "ticket.filters",
        access: "read",
        path: "v2/ticket/filter/list",
        summary: "工单筛选器列表",
        params: [
          { flag: "staffId", kind: "int" },
          { flag: "status", kind: "int" },
        ],
        validate: (body) => {
          if (body.status !== undefined && ![0, 1].includes(Number(body.status))) {
            throw new ParamError("--status 只能是 0（全部）或 1（已启用）");
          }
        },
      },
      create: {
        id: "ticket.create",
        access: "write",
        path: "v2/ticket/create",
        summary: "创建工单",
        response: "messageId",
        params: [
          { flag: "title", kind: "string", required: true },
          { flag: "content", kind: "string", required: true },
          { flag: "uniqueId", kind: "string" },
          { flag: "staffId", kind: "int" },
          { flag: "fromType", kind: "int" },
          { flag: "userName", kind: "string" },
          { flag: "uid", aliases: ["userAccount"], kind: "string" },
          { flag: "userMobile", kind: "string" },
          { flag: "userEmail", kind: "string" },
          { flag: "toEmail", kind: "string" },
          { flag: "typeId", kind: "int" },
          { flag: "targetGroupId", kind: "int" },
          { flag: "targetStaffId", kind: "int" },
          { flag: "priority", kind: "int" },
          { flag: "templateId", kind: "int" },
          { flag: "connectionId", kind: "int" },
          { flag: "followerIds", kind: "csv" },
          { flag: "attachments", kind: "json" },
          { flag: "customFields", kind: "json" },
          { flag: "properties", kind: "json" },
        ],
        validate: (body) => {
          if (body.fromType !== 8 && body.staffId === undefined) {
            throw new ParamError("创建工单需要 --staffId（fromType=8 的邮件工单除外）");
          }
          requireOneOf(body, ["uid", "userMobile"], "创建工单需要用户标识");
          if (body.fromType === 8 && body.userEmail === undefined) {
            throw new ParamError("邮件工单（fromType=8）需要 --userEmail");
          }
        },
      },
      modify: {
        id: "ticket.modify",
        access: "write",
        path: "v2/ticket/modify",
        summary: "修改工单字段",
        positionals: [{ name: "ticketId", field: "ticketId", kind: "int", required: true }],
        params: [
          { flag: "staffId", kind: "int", required: true },
          { flag: "type", kind: "int", required: true },
          // SDK uses is_null(): 0 must be sent explicitly even when unused.
          { flag: "customId", kind: "int", default: 0 },
          { flag: "fieldId", kind: "int", default: 0 },
          { flag: "value", kind: "string" },
        ],
        validate: (body) => {
          const type = Number(body.type);
          if (![0, 1, 2, 3].includes(type)) {
            throw new ParamError("--type 只能是 0|1|2|3");
          }
          if (type !== 0 && Number(body.customId) !== 0) {
            throw new ParamError("type!=0 时 customId 必须为 0");
          }
          if (type === 0 && Number(body.fieldId) !== 0) {
            throw new ParamError("type=0 时 fieldId 必须为 0");
          }
        },
      },
      "batch-modify": {
        id: "ticket.batch-modify",
        access: "write",
        path: "v2/ticket/batch/modify",
        summary: "批量修改工单字段",
        positionals: [{ name: "ticketId", field: "ticketId", kind: "int", required: true }],
        params: [
          { flag: "staffId", kind: "int", required: true },
          { flag: "customFields", kind: "json", required: true },
        ],
      },
      finish: {
        id: "ticket.finish",
        access: "write",
        path: "v2/ticket/finish",
        summary: "完成工单",
        positionals: [{ name: "ticketId", field: "ticketId", kind: "int", required: true }],
        params: [
          { flag: "staffId", kind: "int", required: true },
          { flag: "comment", kind: "string" },
          { flag: "attachments", kind: "json" },
        ],
      },
      transfer: {
        id: "ticket.transfer",
        access: "write",
        path: "v2/ticket/transfer",
        summary: "转派工单",
        response: "messageStatus",
        positionals: [{ name: "ticketId", field: "ticketId", kind: "int", required: true }],
        params: [
          { flag: "staffId", kind: "int", required: true },
          { flag: "targetGroupId", kind: "int" },
          { flag: "targetStaffId", kind: "int" },
          { flag: "comment", kind: "string" },
          { flag: "attachments", kind: "json" },
        ],
        validate: (body) => {
          requireOneOf(body, ["targetGroupId", "targetStaffId"], "转派目标");
        },
      },
    },
  },

  staff: {
    summary: "客服账号（列表/详情）",
    aliases: { ls: "list", show: "detail" },
    ops: {
      list: {
        id: "staff.list",
        access: "read",
        path: "v2/staff/list/new",
        summary: "客服列表",
        params: [
          { flag: "status", kind: "int" },
          { flag: "role", kind: "int" },
        ],
      },
      detail: {
        id: "staff.detail",
        access: "read",
        path: "kefu/v2/condition/query",
        summary: "按条件查询单个客服",
        params: [
          { flag: "id", kind: "int" },
          { flag: "nickname", kind: "string" },
          { flag: "email", kind: "string" },
          { flag: "phone", kind: "string" },
          { flag: "workNumber", kind: "string" },
          { flag: "realname", kind: "string" },
        ],
        validate: (body) => {
          requireOneOf(
            body,
            ["id", "nickname", "email", "phone", "workNumber", "realname"],
            "查询条件"
          );
        },
      },
    },
  },

  session: {
    summary: "会话 statistic 报表与导出",
    aliases: {
      "summary-result": "summary-result",
      "export-check": "export-check",
      "export-one": "export-one",
      "export-message": "export-message",
      "user-profile": "user-profile",
      salary: "salary-detail",
    },
    ops: {
      summary: {
        id: "session.summary",
        access: "write",
        path: "session/summary",
        summary: "提交会话总结任务",
        params: [{ flag: "sessionId", kind: "string", required: true }],
      },
      "summary-result": {
        id: "session.summary-result",
        access: "read",
        path: "session/summary/getResult",
        summary: "查询会话总结结果",
        params: [{ flag: "sessionId", kind: "string", required: true }],
      },
      quality: {
        id: "session.quality",
        access: "read",
        path: "statistic/staffquality",
        summary: "客服质检统计",
        params: statParams,
      },
      attendance: {
        id: "session.attendance",
        access: "read",
        path: "statistic/staffAttendance",
        summary: "客服考勤统计",
        params: statParams,
      },
      "salary-detail": {
        id: "session.salary-detail",
        access: "read",
        path: "statistic/salaryDetail",
        summary: "客服薪资明细",
        params: [
          { flag: "staffId", kind: "int", required: true },
          { flag: "startTime", kind: "ms" },
        ],
      },
      workload: {
        id: "session.workload",
        access: "read",
        // SDK spelling: keep it.
        path: "statistic/staffworklod",
        summary: "客服工作量统计",
        params: statParams,
      },
      satisfaction: {
        id: "session.satisfaction",
        access: "read",
        path: "statistic/satisfaction/report",
        summary: "满意度统计",
        params: statParams,
      },
      review: {
        id: "session.review",
        access: "read",
        path: "statistic/overview",
        summary: "会话总览统计",
        params: [
          { flag: "sessionOrigin", kind: "int" },
          { flag: "staffIds", kind: "csv" },
          { flag: "distributeIds", kind: "csv" },
          { flag: "distributeStaffIds", kind: "csv" },
          { flag: "startTime", kind: "ms" },
          { flag: "endTime", kind: "ms" },
        ],
      },
      export: {
        id: "session.export",
        access: "write",
        path: "export/session",
        summary: "创建会话导出任务（写操作）",
        // BaseDiyMessageResponse('key'): plain-text message -> data.key
        response: "messageKey",
        params: [
          { flag: "start", kind: "ms", required: true },
          { flag: "end", kind: "ms", required: true },
        ],
        validate: (body) => {
          if (Number(body.start) > Number(body.end)) {
            throw new ParamError("--start 不能晚于 --end");
          }
        },
      },
      "export-check": {
        id: "session.export-check",
        access: "read",
        path: "export/session/check",
        summary: "查询会话导出任务",
        // BaseDiyMessageResponse('link'): plain-text message -> data.link
        response: "messageLink",
        params: [{ flag: "key", kind: "string", required: true }],
      },
      "export-one": {
        id: "session.export-one",
        access: "read",
        path: "export/session/one",
        summary: "导出单个会话",
        params: [{ flag: "sessionId", kind: "string", required: true }],
      },
      "export-message": {
        id: "session.export-message",
        access: "read",
        path: "export/session/one/message",
        summary: "导出单个会话消息",
        params: [{ flag: "sessionId", kind: "string", required: true }],
      },
      "user-profile": {
        id: "session.user-profile",
        access: "read",
        path: "session/user/profile",
        summary: "会话用户画像",
        response: "messageJson",
        params: [{ flag: "sessionId", kind: "string", required: true }],
      },
    },
  },

  ipcc: {
    summary: "在线客服会话记录与智能小结",
    ops: {
      list: {
        id: "ipcc.list",
        access: "read",
        path: "ipcc/ipccrecordnew",
        summary: "会话记录列表",
        response: "dataJson",
        params: [
          { flag: "startTime", kind: "ms", required: true },
          { flag: "endTime", kind: "ms", required: true },
        ],
      },
      detail: {
        id: "ipcc.detail",
        access: "read",
        path: "ipcc/single/ipccrecordnew",
        summary: "会话记录详情",
        params: [{ flag: "sessionId", kind: "string", required: true }],
      },
      "submit-summary": {
        id: "ipcc.submit-summary",
        access: "write",
        path: "ipcc/intelligent/submit",
        summary: "提交智能小结",
        params: [
          { flag: "sessionId", kind: "string", required: true },
          { flag: "templateId", kind: "int", required: true },
        ],
      },
      "summary-result": {
        id: "ipcc.summary-result",
        access: "read",
        path: "ipcc/intelligent/getResult",
        summary: "查询智能小结结果",
        params: [{ flag: "sessionId", kind: "string", required: true }],
      },
    },
  },

  wxwork: {
    summary: "企业微信消息任务",
    ops: {
      "query-task": {
        id: "wxwork.query-task",
        access: "read",
        path: "wxwork/queryWxworkMsgTaskTargets",
        summary: "查询企微消息任务发送结果",
        params: [{ flag: "taskId", kind: "string", required: true }],
      },
      "create-task": {
        id: "wxwork.create-task",
        access: "write",
        path: "wxwork/createWxworkMsgTask",
        summary: "创建企微消息任务",
        params: [
          { flag: "requestId", kind: "string", required: true },
          { flag: "sendUserId", kind: "string", required: true },
          { flag: "taskType", kind: "int", required: true },
          { flag: "targetIds", kind: "csv", required: true },
          { flag: "contents", kind: "json", required: true },
        ],
        validate: (body) => {
          const type = Number(body.taskType);
          if (type !== 1 && type !== 2) {
            throw new ParamError("--taskType 只能是 1（客户群发）或 2（客户群群发）");
          }
          if (!Array.isArray(body.contents) || body.contents.length === 0) {
            throw new ParamError("--contents 必须是非空 JSON 数组");
          }
        },
      },
    },
  },

  wecall: {
    summary: "外呼任务（独立签名通道，全部为写操作）",
    ops: {
      "task-save": {
        id: "wecall.task-save",
        access: "write",
        path: "wecall/v1/task/save",
        summary: "创建/更新外呼任务",
        client: "wecall",
        allowData: true,
        params: [
          { flag: "taskId", kind: "int" },
          { flag: "taskName", kind: "string", required: true },
          { flag: "botId", kind: "int", required: true },
          { flag: "robotSeat", kind: "int", required: true },
          { flag: "recall", kind: "int", required: true },
          { flag: "startType", kind: "int", required: true },
        ],
        validate: (body) => {
          const lineType = body.lineType === undefined ? undefined : Number(body.lineType);
          if ((lineType === 0 || lineType === 3) && body.didNumbers === undefined) {
            throw new ParamError("lineType=0/3 时需要 --data 中提供 didNumbers");
          }
          if (lineType === 1 && body.linePolicyId === undefined) {
            throw new ParamError("lineType=1 时需要 --data 中提供 linePolicyId");
          }
          if (Number(body.startType) === 1) {
            for (const field of ["executeBeginTime", "executeEndTime", "cycle", "executeTimeInterval"]) {
              if (body[field] === undefined) {
                throw new ParamError(`startType=1 时需要 --data 中提供 ${field}`);
              }
            }
          }
          if (Number(body.flashSms) === 1 && body.flashSmsConf === undefined) {
            throw new ParamError("flashSms=1 时需要 --data 中提供 flashSmsConf");
          }
          if (Number(body.hangupSmsMod) === 1 && body.hangupSmsAdvancedConf === undefined) {
            throw new ParamError("hangupSmsMod=1 时需要 --data 中提供 hangupSmsAdvancedConf");
          }
        },
      },
      "task-import": {
        id: "wecall.task-import",
        access: "write",
        // SDK spelling: keep it.
        path: "wecall/v1/task/importCustomerWhitResult",
        summary: "向外呼任务导入客户",
        client: "wecall",
        params: [
          { flag: "taskId", kind: "int", required: true },
          { flag: "customerList", kind: "json", required: true },
          { flag: "removeRepeat", kind: "bool" },
          { flag: "encryptedPhone", kind: "bool" },
          { flag: "onCall", kind: "bool" },
        ],
        validate: (body) => {
          const list = body.customerList;
          if (!Array.isArray(list) || list.length === 0 || list.length > 100) {
            throw new ParamError("--customerList 必须是 1~100 项的 JSON 数组");
          }
          list.forEach((item, index) => {
            if (
              item === null ||
              typeof item !== "object" ||
              typeof (item as Record<string, unknown>).phone !== "string" ||
              (item as Record<string, unknown>).properties === undefined
            ) {
              throw new ParamError(`customerList[${index}] 需要 phone 和 properties`);
            }
          });
        },
      },
      "task-start": {
        id: "wecall.task-start",
        access: "write",
        path: "wecall/v1/task/startTiming",
        summary: "启动定时外呼任务",
        client: "wecall",
        params: [{ flag: "taskId", kind: "int", required: true }],
      },
    },
  },
};

const FIXED_OPERATIONS: Record<string, OperationRef> = {
  "template.list": { id: "template.list", access: "read" },
  "template.fields": { id: "template.fields", access: "read" },
  "doctor.run": { id: "doctor.run", access: "read" },
};

const TEMPLATE_ALIASES: Record<string, string> = {
  ls: "list",
  show: "fields",
  get: "fields",
  detail: "fields",
};

/** Resolve an operation without executing it, so the permission gate runs first. */
export function resolveOperation(command: string, args: string[]): OperationRef | undefined {
  if (command === "doctor") return FIXED_OPERATIONS["doctor.run"];
  if (command === "template") {
    const requested = args[0] ?? "list";
    const alias = Object.hasOwn(TEMPLATE_ALIASES, requested)
      ? TEMPLATE_ALIASES[requested]
      : undefined;
    const key = `template.${alias ?? requested}`;
    return Object.hasOwn(FIXED_OPERATIONS, key) ? FIXED_OPERATIONS[key] : undefined;
  }
  const spec = API_COMMANDS[command];
  if (!spec || !Object.hasOwn(API_COMMANDS, command)) return undefined;
  const requested = args[0];
  if (!requested) return undefined;
  const alias = spec.aliases && Object.hasOwn(spec.aliases, requested)
    ? spec.aliases[requested]
    : undefined;
  const sub = alias ?? requested;
  if (!Object.hasOwn(spec.ops, sub)) return undefined;
  const op = spec.ops[sub];
  return op ? { id: op.id, access: op.access } : undefined;
}

/** All flags the CLI parser must accept. */
export const API_FLAG_NAMES: readonly string[] = Array.from(
  new Set(
    Object.values(API_COMMANDS).flatMap((spec) =>
      Object.values(spec.ops).flatMap((op) => [
        ...(op.params ?? []).flatMap((param) => [param.flag, ...(param.aliases ?? [])]),
        ...(op.allowData ? ["data"] : []),
      ])
    )
  )
).sort();

export function commandHelp(command: string): string {
  const spec = API_COMMANDS[command];
  if (!spec) return "";
  const lines = [`qiyub ${command} <子命令> [参数] — ${spec.summary}`, "", "子命令:"];
  for (const [name, op] of Object.entries(spec.ops)) {
    lines.push(`  ${name.padEnd(16)} ${op.access === "write" ? "[写] " : "[读] "}${op.summary}`);
  }
  lines.push("", "参数: --<字段名> <值>；复杂结构用 JSON，例如 --customFields '[{\"id\":1,\"value\":\"x\"}]'");
  lines.push("示例见 README。所有命令均受 profile 的 permissions 配置约束。");
  return lines.join("\n");
}

export async function runApiCommand(
  ctx: CommandContext,
  command: string,
  args: string[]
): Promise<CommandResult> {
  const spec = API_COMMANDS[command];
  if (!spec || !Object.hasOwn(API_COMMANDS, command)) {
    throw new UsageError(`未知命令 "${command}"`);
  }
  const requested = args[0];
  if (!requested) {
    throw new UsageError(`缺少子命令：qiyub ${command} <${Object.keys(spec.ops).join("|")}>`);
  }
  const alias = spec.aliases && Object.hasOwn(spec.aliases, requested)
    ? spec.aliases[requested]
    : undefined;
  const sub = alias ?? requested;
  const op = Object.hasOwn(spec.ops, sub) ? spec.ops[sub] : undefined;
  if (!op) {
    throw new UsageError(
      `未知子命令 "${command} ${requested}"（可用：${Object.keys(spec.ops).join(" / ")}）`
    );
  }

  const body = buildBody(op, args.slice(1), ctx.flags);
  op.validate?.(body);

  const client = op.client === "wecall" ? ctx.wecall : ctx.client;
  const result = await client.post(op.path, body);

  return {
    action: sub,
    data: normalizeResponse(op, result),
  };
}

function buildBody(
  op: ApiOperation,
  args: string[],
  flags: Record<string, string | boolean | undefined>
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  const rawData = flags.data;

  if (op.allowData && rawData !== undefined) {
    if (typeof rawData !== "string") throw new ParamError("--data 必须传入 JSON 字符串");
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      throw new ParamError("--data 不是合法 JSON");
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new ParamError("--data 必须是 JSON 对象");
    }
    Object.assign(body, parsed);
  } else if (!op.allowData && rawData !== undefined) {
    throw new ParamError(`操作 ${op.id} 不支持 --data`);
  }

  for (const param of op.params ?? []) {
    const raw = findFlag(flags, param);
    if (raw === undefined) {
      if (param.required) throw new ParamError(`缺少参数 --${param.flag}`);
      if (param.default !== undefined) body[param.field ?? param.flag] = param.default;
      continue;
    }
    body[param.field ?? param.flag] = parseParamValue(param, raw);
  }

  const positionals = op.positionals ?? [];
  const required = positionals.filter((pos) => pos.required);
  if (args.length < required.length) {
    throw new ParamError(
      `缺少位置参数：${required.map((pos) => `<${pos.name}>`).join(" ")}`
    );
  }
  if (args.length > positionals.length) {
    throw new UsageError(
      `${op.id} 只接受 ${positionals.length} 个位置参数（多余：${args.slice(positionals.length).join(" ")}）`
    );
  }
  positionals.forEach((pos, index) => {
    const value = args[index];
    if (value === undefined) return;
    body[pos.field] = pos.kind === "int" ? parseIntFlag(value, `--${pos.name}`, { min: 1 }) : value;
  });

  return body;
}

function findFlag(
  flags: Record<string, string | boolean | undefined>,
  param: ApiParam
): string | undefined {
  for (const name of [param.flag, ...(param.aliases ?? [])]) {
    const value = flags[name];
    if (typeof value === "string") return value;
  }
  return undefined;
}

function parseParamValue(param: ApiParam, value: string): unknown {
  switch (param.kind) {
    case "string":
      return value;
    case "int":
      return parseIntFlag(value, `--${param.flag}`);
    case "json":
      try {
        return JSON.parse(value);
      } catch {
        throw new ParamError(`--${param.flag} 不是合法 JSON`);
      }
    case "csv":
      return value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
    case "ms": {
      if (/^\d+$/.test(value)) return Number(value);
      const parsed = Date.parse(value);
      if (Number.isNaN(parsed)) {
        throw new ParamError(`--${param.flag} 不是合法时间（当前 ${value}）`);
      }
      return parsed;
    }
    case "bool":
      if (value === "1" || value.toLowerCase() === "true") return true;
      if (value === "0" || value.toLowerCase() === "false") return false;
      throw new ParamError(`--${param.flag} 只能是 true|false|1|0`);
  }
}

function normalizeResponse(op: ApiOperation, result: QiyuApiResult): unknown {
  const message = result.raw.message;
  const messageText = typeof message === "string" ? message : undefined;

  switch (op.response ?? "auto") {
    case "dataJson": {
      const data = result.data;
      if (Array.isArray(data)) return { list: data };
      return data ?? { list: [] };
    }
    case "messageId":
      return messageText && messageText.trim() !== "" ? { id: messageText } : result.data;
    case "messageStatus":
      return messageText !== undefined ? { status: messageText } : result.data;
    case "messageKey":
      return messageText !== undefined ? { key: messageText } : result.data;
    case "messageLink":
      return messageText !== undefined ? { link: messageText } : result.data;
    case "messageJson": {
      if (messageText) {
        try {
          return JSON.parse(messageText);
        } catch {
          return result.data;
        }
      }
      return result.data;
    }
    case "plain":
      return messageText !== undefined ? { message: messageText } : result.data;
    default:
      return result.data;
  }
}
