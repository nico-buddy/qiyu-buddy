import { runTemplateCommand } from "../src/commands/template";
import type { CommandContext } from "../src/commands/types";
import type { ResolvedConfig, ResolvedProfile } from "../src/config/config";
import { ParamError, UsageError } from "../src/errors";
import type { QiyuApiResult, QiyuClientLike } from "../src/qiyu/client";

class FakeClient implements QiyuClientLike {
  calls: Array<{ pathname: string; payload: Record<string, unknown> }> = [];

  constructor(private readonly data: unknown) {}

  async post(
    pathname: string,
    payload: Record<string, unknown>
  ): Promise<QiyuApiResult> {
    this.calls.push({ pathname, payload });
    return {
      data: this.data,
      raw: { code: 200, data: this.data },
      httpStatus: 200,
      durationMs: 1,
    };
  }
}

function makeCtx(
  client: QiyuClientLike,
  flags: CommandContext["flags"] = {}
): CommandContext {
  return {
    config: { configPath: "test", profiles: {}, output: { format: "json", maxColWidth: 60 }, timeoutMs: 1000 } as ResolvedConfig,
    profile: {
      name: "test",
      baseUrl: "http://qiyukf.com",
      host: "qiyukf.com",
      appKey: "k",
      appSecret: "s",
      appKeySource: "config",
      appSecretSource: "config",
      timeoutMs: 1000,
    } as ResolvedProfile,
    client,
    wecall: client,
    env: {},
    cwd: process.cwd(),
    flags,
    stderr: { write: () => true } as unknown as NodeJS.WritableStream,
  };
}

const TEMPLATE_LIST = {
  list: [
    { id: 6099400, name: "深度分析关怀工单", status: 1, updateTime: "2025-01-01 10:00:00" },
    { id: 4972076, name: "魔力异常提醒工单", status: 0, updateTime: "2025-02-02 11:00:00" },
  ],
};

describe("template command", () => {
  it("lists templates with the default status=-1", async () => {
    const client = new FakeClient(TEMPLATE_LIST);
    const result = await runTemplateCommand(makeCtx(client), []);

    expect(result.action).toBe("list");
    expect(client.calls[0]).toEqual({
      pathname: "v2/ticket/template/list",
      payload: { status: -1 },
    });
    const data = result.data as { count: number; items: Array<Record<string, unknown>> };
    expect(data.count).toBe(2);
    expect(data.items[0]).toMatchObject({
      templateId: 6099400,
      name: "深度分析关怀工单",
      status: 1,
      createdAt: "2025-01-01 10:00:00",
    });
  });

  it("passes --status and filters with --grep", async () => {
    const client = new FakeClient({ templates: TEMPLATE_LIST.list });
    const result = await runTemplateCommand(
      makeCtx(client, { status: "1", grep: "关怀" }),
      ["list"]
    );

    expect(client.calls[0]?.payload).toEqual({ status: 1 });
    const data = result.data as { count: number; items: Array<Record<string, unknown>> };
    expect(data.count).toBe(1);
    expect(data.items[0]?.name).toBe("深度分析关怀工单");
  });

  it("rejects an invalid status", async () => {
    const client = new FakeClient(TEMPLATE_LIST);
    await expect(
      runTemplateCommand(makeCtx(client, { status: "9" }), ["list"])
    ).rejects.toBeInstanceOf(ParamError);
  });

  it("shows template fields", async () => {
    const client = new FakeClient({
      templateId: 6099400,
      name: "深度分析关怀工单",
      fields: [
        {
          fieldId: 4731185,
          name: "机构地址",
          type: 1,
          required: true,
          options: [{ name: "上海" }, { name: "北京" }],
        },
      ],
    });

    const result = await runTemplateCommand(makeCtx(client), ["fields", "6099400"]);
    expect(client.calls[0]).toEqual({
      pathname: "v2/ticket/template/fields",
      payload: { templateId: 6099400 },
    });

    const data = result.data as {
      templateId: number;
      templateName?: string;
      fieldCount: number;
      fields: Array<Record<string, unknown>>;
    };
    expect(data.templateId).toBe(6099400);
    expect(data.templateName).toBe("深度分析关怀工单");
    expect(data.fieldCount).toBe(1);
    expect(data.fields[0]).toMatchObject({ fieldId: 4731185, name: "机构地址", required: true });
    expect(String(data.fields[0]?.options)).toContain("2 项");
  });

  it("supports show as an alias", async () => {
    const client = new FakeClient({ fields: [] });
    const result = await runTemplateCommand(makeCtx(client), ["show", "1"]);
    expect(result.action).toBe("fields");
  });

  it("requires a numeric template id", async () => {
    const client = new FakeClient({});
    await expect(runTemplateCommand(makeCtx(client), ["fields"])).rejects.toBeInstanceOf(
      ParamError
    );
    await expect(
      runTemplateCommand(makeCtx(client), ["fields", "abc"])
    ).rejects.toBeInstanceOf(ParamError);
  });

  it("rejects unknown subcommands", async () => {
    const client = new FakeClient({});
    await expect(runTemplateCommand(makeCtx(client), ["nope"])).rejects.toBeInstanceOf(
      UsageError
    );
  });
});
