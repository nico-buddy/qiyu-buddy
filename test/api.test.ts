import { resolveOperation, runApiCommand } from "../src/commands/api";
import type { CommandContext } from "../src/commands/types";
import type { ResolvedConfig, ResolvedProfile } from "../src/config/config";
import { PermissionError, UsageError } from "../src/errors";
import { extractData, type QiyuApiResult, type QiyuClientLike } from "../src/qiyu/client";
import type { WecallClientLike } from "../src/qiyu/wecall";
import { DEFAULT_PERMISSIONS } from "../src/permissions";

class RecordingClient implements QiyuClientLike, WecallClientLike {
  calls: Array<{ pathname: string; payload: Record<string, unknown> }> = [];

  constructor(private readonly raw: Record<string, unknown> = { code: 200, data: [] }) {}

  async post(
    pathname: string,
    payload: Record<string, unknown>
  ): Promise<QiyuApiResult> {
    this.calls.push({ pathname, payload });
    return {
      data: extractData(this.raw),
      raw: this.raw,
      httpStatus: 200,
      durationMs: 1,
    };
  }
}

function makeCtx(
  client: QiyuClientLike,
  flags: Record<string, string | boolean | undefined> = {},
  wecall: WecallClientLike = client
): CommandContext {
  const profile: ResolvedProfile = {
    name: "test",
    baseUrl: "http://qiyukf.com",
    host: "qiyukf.com",
    appKey: "k",
    appSecret: "s",
    appKeySource: "config",
    appSecretSource: "config",
    timeoutMs: 1000,
    permissions: { ...DEFAULT_PERMISSIONS },
  };
  return {
    config: {
      configPath: "test",
      profiles: {},
      output: { format: "json", maxColWidth: 60 },
      timeoutMs: 1000,
    } as ResolvedConfig,
    profile,
    client,
    wecall,
    env: {},
    cwd: process.cwd(),
    flags,
    stderr: { write: () => true } as unknown as NodeJS.WritableStream,
  };
}

describe("declarative API commands", () => {
  it("maps ticket list flags to the SDK body", async () => {
    const client = new RecordingClient({ code: 200, data: { list: [] } });
    const ctx = makeCtx(client, { staffId: "12", filterId: "3", limit: "20" });
    const result = await runApiCommand(ctx, "ticket", ["list"]);

    expect(result.action).toBe("list");
    expect(client.calls[0]).toEqual({
      pathname: "v2/ticket/list",
      payload: { staffId: 12, filterId: 3, limit: 20 },
    });
  });

  it("maps positional ticketId to the ticketId body field", async () => {
    const client = new RecordingClient();
    await runApiCommand(makeCtx(client), "ticket", ["detail", "4965636"]);
    expect(client.calls[0]).toEqual({
      pathname: "v2/ticket/new/detail",
      payload: { ticketId: 4965636 },
    });
  });

  it("accepts --userAccount as an alias for uid on create", async () => {
    const client = new RecordingClient({ code: 200, message: "12345" });
    const ctx = makeCtx(client, {
      title: "标题",
      content: "内容",
      staffId: "7",
      userAccount: "u-1",
    });
    const result = await runApiCommand(ctx, "ticket", ["create"]);

    expect(client.calls[0]?.payload).toEqual({
      title: "标题",
      content: "内容",
      staffId: 7,
      uid: "u-1",
    });
    expect(result.data).toEqual({ id: "12345" });
  });

  it("requires a user identifier when creating a ticket", async () => {
    const client = new RecordingClient();
    const ctx = makeCtx(client, { title: "标题", content: "内容", staffId: "7" });
    await expect(runApiCommand(ctx, "ticket", ["create"])).rejects.toThrow(/uid/);
    expect(client.calls).toHaveLength(0);
  });

  it("sends zero customId/fieldId explicitly on modify", async () => {
    const client = new RecordingClient();
    const ctx = makeCtx(client, { staffId: "7", type: "0", value: "x" });
    await runApiCommand(ctx, "ticket", ["modify", "123"]);
    expect(client.calls[0]?.payload).toEqual({
      staffId: 7,
      type: 0,
      customId: 0,
      fieldId: 0,
      value: "x",
      ticketId: 123,
    });
  });

  it("rejects mutually exclusive modify fields", async () => {
    const ctx = makeCtx(new RecordingClient(), {
      staffId: "7",
      type: "2",
      customId: "9",
    });
    await expect(runApiCommand(ctx, "ticket", ["modify", "123"])).rejects.toThrow(
      /customId 必须为 0/
    );
  });

  it("converts human time flags to epoch milliseconds", async () => {
    const client = new RecordingClient();
    const ctx = makeCtx(client, {
      model: "1",
      startTime: "2024-01-01 00:00:00",
      endTime: "1700000000",
    });
    await runApiCommand(ctx, "session", ["quality"]);
    const payload = client.calls[0]?.payload as Record<string, unknown>;
    expect(payload.model).toBe(1);
    expect(payload.startTime).toBe(Date.parse("2024-01-01 00:00:00"));
    expect(payload.endTime).toBe(1700000000);
  });

  it("routes wecall operations through the dedicated client and merges --data", async () => {
    const api = new RecordingClient();
    const wecall = new RecordingClient({ code: 200, data: { taskId: 8 } });
    const ctx = makeCtx(
      api,
      {
        taskName: "外呼",
        botId: "2",
        robotSeat: "3",
        recall: "0",
        startType: "0",
        data: '{"lineType":3,"didNumbers":["4000000000"]}',
      },
      wecall
    );
    const result = await runApiCommand(ctx, "wecall", ["task-save"]);

    expect(api.calls).toHaveLength(0);
    expect(wecall.calls[0]?.pathname).toBe("wecall/v1/task/save");
    expect(wecall.calls[0]?.payload).toEqual({
      lineType: 3,
      didNumbers: ["4000000000"],
      taskName: "外呼",
      botId: 2,
      robotSeat: 3,
      recall: 0,
      startType: 0,
    });
    expect(result.data).toEqual({ taskId: 8 });
  });

  it("rejects --data on operations that do not support it", async () => {
    const ctx = makeCtx(new RecordingClient(), { data: "{}" });
    await expect(runApiCommand(ctx, "ticket", ["list"])).rejects.toThrow(/不支持 --data/);
  });

  it("reports unknown subcommands", async () => {
    const ctx = makeCtx(new RecordingClient());
    await expect(runApiCommand(ctx, "ticket", ["delete"])).rejects.toThrow(UsageError);
  });

  it("does not resolve inherited object properties as operations", () => {
    expect(resolveOperation("wecall", ["constructor"])).toBeUndefined();
    expect(resolveOperation("ipcc", ["toString"])).toBeUndefined();
    expect(resolveOperation("template", ["constructor"])).toBeUndefined();
  });

  it("unwraps plain-text export key and link from message", async () => {
    const api = new RecordingClient({ code: 200, message: "export-key-123" });
    const exportResult = await runApiCommand(
      makeCtx(api, { start: "2024-01-01", end: "2024-01-02" }),
      "session",
      ["export"]
    );
    expect(exportResult.data).toEqual({ key: "export-key-123" });

    const check = new RecordingClient({ code: 200, message: "https://example.com/file" });
    const checkResult = await runApiCommand(
      makeCtx(check, { key: "export-key-123" }),
      "session",
      ["export-check"]
    );
    expect(checkResult.data).toEqual({ link: "https://example.com/file" });
  });

  it("wraps ipcc list results in a list field like the SDK", async () => {
    const api = new RecordingClient({ code: 200, data: "[{\"id\":1}]" });
    const result = await runApiCommand(
      makeCtx(api, { startTime: "2024-01-01", endTime: "2024-01-02" }),
      "ipcc",
      ["list"]
    );
    expect(result.data).toEqual({ list: [{ id: 1 }] });
  });

  it("rejects an inverted export time range", async () => {
    const api = new RecordingClient();
    await expect(
      runApiCommand(
        makeCtx(api, { start: "2024-01-03", end: "2024-01-01" }),
        "session",
        ["export"]
      )
    ).rejects.toThrow(/--start 不能晚于 --end/);
    expect(api.calls).toHaveLength(0);
  });

  it("allows salary detail without a start time", async () => {
    const api = new RecordingClient();
    await runApiCommand(makeCtx(api, { staffId: "9" }), "session", ["salary-detail"]);
    expect(api.calls[0]?.payload).toEqual({ staffId: 9 });
  });

  it("validates filter status and converts connectionId to int", async () => {
    const api = new RecordingClient({ code: 200, message: "7" });
    await expect(
      runApiCommand(makeCtx(api, { status: "5" }), "ticket", ["filters"])
    ).rejects.toThrow(/--status 只能是 0/);

    const ctx = makeCtx(api, {
      title: "t",
      content: "c",
      staffId: "1",
      uid: "u",
      connectionId: "123",
    });
    await runApiCommand(ctx, "ticket", ["create"]);
    expect(api.calls[0]?.payload.connectionId).toBe(123);
  });
});
