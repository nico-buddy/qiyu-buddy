import type { ErrorEnvelope, SuccessEnvelope } from "../src/output/envelope";
import { displayWidth, renderError, renderSuccess } from "../src/output/format";

const options = { maxColWidth: 20 };

const success: SuccessEnvelope = {
  ok: true,
  command: "ticket",
  action: "list",
  profile: "test",
  host: "qiyukf.com",
  data: {
    count: 2,
    items: [
      { id: 1, name: "工单A" },
      { id: 2, name: "工单B" },
    ],
  },
  durationMs: 12,
};

describe("output rendering", () => {
  it("emits the full envelope in json mode", () => {
    const text = renderSuccess(success, "json", options);
    expect(JSON.parse(text)).toEqual(success);
  });

  it("renders scalars and rows in table mode", () => {
    const text = renderSuccess(success, "table", options);
    expect(text).toContain("profile: test");
    expect(text).toContain("count: 2");
    expect(text).toContain("id");
    expect(text).toContain("name");
    expect(text).toContain("工单A");
    expect(text).toContain("(2 rows)");
  });

  it("renders an empty array as (empty)", () => {
    const text = renderSuccess({ ...success, data: { count: 0, items: [] } }, "table", options);
    expect(text).toContain("(empty)");
  });

  it("renders errors with upstream detail", () => {
    const envelope: ErrorEnvelope = {
      ok: false,
      command: "ticket",
      action: "ticket.list",
      profile: "test",
      code: "UPSTREAM",
      reason: "boom",
      upstream: { httpStatus: 500, apiCode: 42, uri: "http://x/openapi/v2/ticket/list" },
      durationMs: 1,
    };
    const text = renderError(envelope);
    expect(text).toContain("error [UPSTREAM] boom");
    expect(text).toContain("httpStatus=500");
    expect(text).toContain("apiCode=42");
  });

  it("measures CJK characters as double width", () => {
    expect(displayWidth("abc")).toBe(3);
    expect(displayWidth("中文")).toBe(4);
    expect(displayWidth("a中b")).toBe(4);
  });
});
