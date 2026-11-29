import { ParamError, UsageError } from "../errors";
import {
  TEMPLATE_FIELDS_PATH,
  TEMPLATE_LIST_PATH,
} from "../qiyu/client";
import {
  parseIntFlag,
  parseColumns,
  type CommandContext,
  type CommandResult,
} from "./types";

const LIST_SUBCOMMANDS = new Set(["list", "ls"]);
const FIELDS_SUBCOMMANDS = new Set(["fields", "show", "get", "detail"]);

export async function runTemplateCommand(
  ctx: CommandContext,
  args: string[]
): Promise<CommandResult> {
  const sub = args[0] ?? "list";
  if (LIST_SUBCOMMANDS.has(sub)) {
    return listTemplates(ctx, args.slice(1));
  }
  if (FIELDS_SUBCOMMANDS.has(sub)) {
    return showTemplateFields(ctx, args.slice(1));
  }
  throw new UsageError(`未知子命令 "template ${sub}"（支持 list / fields）`);
}

async function listTemplates(
  ctx: CommandContext,
  args: string[]
): Promise<CommandResult> {
  if (args.length > 0) {
    throw new UsageError(`template list 不接受位置参数（多余：${args.join(" ")}）`);
  }

  const status = parseIntFlag(ctx.flags.status, "--status") ?? -1;
  if (![-1, 0, 1].includes(status)) {
    throw new ParamError("--status 只能是 -1（全部）/ 0 / 1");
  }
  const columns = parseColumns(ctx.flags.columns);
  const grep = ctx.flags.grep?.trim().toLowerCase();

  const result = await ctx.client.post(TEMPLATE_LIST_PATH, { status });
  const data = result.data;
  const rawItems = extractArray(data, ["list", "templates", "items", "templateList"]);

  let selected = rawItems;
  if (grep) {
    selected = selected.filter((item) =>
      JSON.stringify(item).toLowerCase().includes(grep)
    );
  }

  const items = selected.map((item) =>
    columns ? projectRaw(item, columns) : normalizeTemplateRow(item)
  );

  const container = asRecord(data);
  const payload: Record<string, unknown> = {
    count: items.length,
    items,
  };
  if (container) {
    if (typeof container.total === "number") payload.total = container.total;
    if (typeof container.totalPage === "number") payload.totalPage = container.totalPage;
  }

  return { action: "list", data: payload };
}

async function showTemplateFields(
  ctx: CommandContext,
  args: string[]
): Promise<CommandResult> {
  const templateId = parseTemplateId(args);

  const result = await ctx.client.post(TEMPLATE_FIELDS_PATH, { templateId });
  const data = result.data;
  const container = asRecord(data);
  const rawFields = extractArray(data, ["fields", "fieldList", "items", "list"]);
  const columns = parseColumns(ctx.flags.columns);

  const payload: Record<string, unknown> = {
    templateId,
  };
  if (container) {
    const name = pickFirst(container, ["name", "templateName", "title"]);
    if (name !== undefined) payload.templateName = name;
  }

  if (rawFields.length > 0) {
    const rows = rawFields.map((field) =>
      columns ? projectRaw(field, columns) : normalizeFieldRow(field)
    );
    payload.fieldCount = rows.length;
    payload.fields = rows;
  } else if (container) {
    // Unknown shape: hand the raw object to the renderer instead of lying with empty rows.
    for (const [key, value] of Object.entries(container)) {
      if (!(key in payload)) payload[key] = value;
    }
  }

  return { action: "fields", data: payload };
}

function parseTemplateId(args: string[]): number {
  if (args.length === 0) {
    throw new ParamError("缺少模板ID：qiyub template fields <templateId>");
  }
  if (args.length > 1) {
    throw new UsageError(`template fields 只接受一个模板ID（多余：${args.slice(1).join(" ")}）`);
  }
  const raw = args[0] as string;
  if (!/^\d+$/.test(raw) || Number(raw) <= 0) {
    throw new ParamError(`模板ID 必须是正整数（当前 ${raw}）`);
  }
  return Number(raw);
}

/**
 * Default list view. Key names follow the raw API (`id`, `name`, `status`,
 * `createTime`), but are renamed for readability.
 */
function normalizeTemplateRow(item: unknown): Record<string, unknown> {
  if (!isRecord(item)) return { value: item };

  const row: Record<string, unknown> = {
    templateId: pickFirst(item, ["templateId", "id", "template_id", "templateID"]),
    name: pickFirst(item, ["name", "templateName", "title", "template_name"]),
    status: pickFirst(item, ["status", "statusName", "state"]),
    createdAt: formatTimestamp(
      pickFirst(item, ["createTime", "createdAt", "created_time", "updateTime"])
    ),
  };

  if (row.templateId === undefined) {
    // Unrecognized shape: show it as-is rather than a row of blanks.
    return item;
  }
  return dropEmpty(row);
}

/**
 * Default field view. `fieldId` is the id used when creating tickets
 * (customFields[].fieldId); `id` is the template-field instance id.
 * Text options live in `description` as a JSON string for select fields.
 */
function normalizeFieldRow(item: unknown): Record<string, unknown> {
  if (!isRecord(item)) return { value: item };

  const row: Record<string, unknown> = {
    fieldId: pickFirst(item, ["fieldId", "field_id", "id"]),
    name: pickFirst(item, ["name", "label", "labelName", "title", "fieldName"]),
    type: pickFirst(item, ["type", "typeName", "fieldType", "field_type"]),
    required: pickFirst(item, ["required", "isRequired", "is_required"]),
    options: summarizeOptions(
      pickFirst(item, ["options", "optionList", "option_list", "values", "choices", "description"])
    ),
    status: pickFirst(item, ["status", "fieldStatus"]),
    hint: pickFirst(item, ["hint"]),
    id: pickFirst(item, ["id"]),
  };

  if (row.fieldId === undefined && row.name === undefined) {
    return item;
  }
  return dropEmpty(row);
}

function projectRaw(item: unknown, columns: string[]): Record<string, unknown> {
  const record = asRecord(item);
  const out: Record<string, unknown> = {};
  for (const column of columns) {
    out[column] = record ? record[column] ?? "" : "";
  }
  return out;
}

function summarizeOptions(value: unknown): unknown {
  let normalized = value;
  if (typeof normalized === "string") {
    const trimmed = normalized.trim();
    if (!trimmed.startsWith("[") && !trimmed.startsWith("{")) return undefined;
    try {
      normalized = JSON.parse(trimmed);
    } catch {
      return undefined;
    }
  }
  if (normalized === undefined || normalized === null) return undefined;
  if (!Array.isArray(normalized)) return normalized;
  if (normalized.length === 0) return "0 项";

  const names = normalized.map((option) => {
    if (isRecord(option)) {
      const name = pickFirst(option, ["name", "label", "title", "value", "text"]);
      if (name !== undefined) return String(name);
    }
    return typeof option === "object" ? JSON.stringify(option) : String(option);
  });
  const preview = names.slice(0, 5).join(", ");
  return names.length > 5 ? `${preview} … (${names.length} 项)` : `${preview} (${names.length} 项)`;
}

/** API timestamps are epoch milliseconds. Render local time, keep raw if unparseable. */
function formatTimestamp(value: unknown): unknown {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return value;
  const ms = value < 1e12 ? value * 1000 : value;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

function dropEmpty(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value === undefined || value === null || value === "") continue;
    out[key] = value;
  }
  return out;
}

function extractArray(data: unknown, keys: string[]): unknown[] {
  if (Array.isArray(data)) return data;
  const container = asRecord(data);
  if (!container) return [];
  for (const key of keys) {
    const value = container[key];
    if (Array.isArray(value)) return value;
  }
  return [];
}

function pickFirst(
  record: Record<string, unknown>,
  keys: string[]
): unknown {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null) return record[key];
  }
  return undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
