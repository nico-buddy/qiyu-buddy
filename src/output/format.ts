import type { ErrorEnvelope, ResolvedFormat, SuccessEnvelope } from "./envelope";

export interface FormatOptions {
  maxColWidth: number;
}

const ARRAY_KEYS = new Set(["items", "fields", "templates", "list", "rows"]);

export function renderSuccess(
  envelope: SuccessEnvelope,
  format: ResolvedFormat,
  options: FormatOptions
): string {
  if (format === "json") return JSON.stringify(envelope, null, 2);

  const header = [
    `profile: ${envelope.profile}`,
    `host: ${envelope.host}`,
    `duration: ${envelope.durationMs}ms`,
  ].join("  ");
  const lines = [header, ""];

  const data = envelope.data;
  if (isRecord(data)) {
    const arrayKey = Object.keys(data).find(
      (key) => ARRAY_KEYS.has(key) && Array.isArray(data[key])
    );
    const scalarEntries = Object.entries(data).filter(([key]) => key !== arrayKey);

    if (scalarEntries.length > 0) {
      lines.push(...renderKeyValues(scalarEntries, options.maxColWidth));
    }

    if (arrayKey) {
      const rows = data[arrayKey];
      if (Array.isArray(rows)) {
        if (scalarEntries.length > 0) lines.push("");
        lines.push(...renderRows(rows, options.maxColWidth));
        lines.push("", `(${rows.length} rows)`);
      }
    }
    return lines.join("\n").replace(/\n+$/, "");
  }

  lines.push(...renderKeyValues([["data", data]], options.maxColWidth));
  return lines.join("\n");
}

export function renderError(envelope: ErrorEnvelope): string {
  const lines = [`error [${envelope.code}] ${envelope.reason}`];
  if (envelope.upstream) {
    const u = envelope.upstream;
    const parts = [
      u.httpStatus !== undefined ? `httpStatus=${u.httpStatus}` : "",
      u.apiCode !== undefined ? `apiCode=${String(u.apiCode)}` : "",
      u.uri ? `uri=${u.uri}` : "",
    ].filter(Boolean);
    if (parts.length > 0) lines.push(`  ${parts.join(" ")}`);
  }
  return lines.join("\n");
}

function renderKeyValues(
  entries: Array<[string, unknown]>,
  maxColWidth: number
): string[] {
  const out: string[] = [];
  for (const [key, value] of entries) {
    const text = cell(value);
    out.push(`${key}: ${clip(text, maxColWidth * 2)}`);
  }
  return out;
}

function renderRows(rows: unknown[], maxColWidth: number): string[] {
  const records = rows.filter(isRecord);
  if (records.length === 0) {
    return rows.length === 0 ? ["(empty)"] : rows.map((row) => cell(row));
  }

  const columns: string[] = [];
  for (const row of records) {
    for (const key of Object.keys(row)) {
      if (!columns.includes(key)) columns.push(key);
    }
  }

  const body = records.map((row) => columns.map((column) => cell(row[column])));
  const widths = columns.map((column, index) => {
    const values = body.map((cells) => cells[index] ?? "");
    const longest = Math.max(displayWidth(column), ...values.map(displayWidth));
    return Math.max(1, Math.min(longest, maxColWidth));
  });

  const line = (cells: string[], alignRight: boolean[]) =>
    cells
      .map((value, index) =>
        pad(fit(value, widths[index] ?? maxColWidth), widths[index] ?? 0, alignRight[index] ?? false)
      )
      .join("  ")
      .replace(/\s+$/, "");

  const out = [line(columns, columns.map(() => false))];
  out.push(widths.map((width) => "-".repeat(width)).join("  "));
  for (const cells of body) {
    out.push(line(cells, columns.map((column, index) => isNumeric(body, index))));
  }
  return out;
}

function isNumeric(body: string[][], index: number): boolean {
  const values = body.map((cells) => cells[index] ?? "").filter((value) => value !== "");
  return values.length > 0 && values.every((value) => /^-?\d+(\.\d+)?$/.test(value));
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value) ?? "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Approximate terminal width: CJK and full-width characters count as 2. */
export function displayWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    width += charWidth(char.codePointAt(0) ?? 0);
  }
  return width;
}

function charWidth(cp: number): number {
  if (cp === 0) return 0;
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  ) {
    return 2;
  }
  return 1;
}

function clip(text: string, width: number): string {
  if (displayWidth(text) <= width) return text;
  if (width <= 1) return text.slice(0, width);
  let result = "";
  let used = 0;
  for (const char of text) {
    const w = charWidth(char.codePointAt(0) ?? 0);
    if (used + w > width - 1) break;
    result += char;
    used += w;
  }
  return `${result}…`;
}

function fit(text: string, width: number): string {
  if (displayWidth(text) <= width) return text;
  return clip(text, width);
}

function pad(text: string, width: number, rightAlign: boolean): string {
  const padding = Math.max(0, width - displayWidth(text));
  return rightAlign ? " ".repeat(padding) + text : text + " ".repeat(padding);
}
