import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";

import { runCli, type CliDeps } from "../src/main";
import type { QiyuApiResult, QiyuClientLike } from "../src/qiyu/client";
import type { WecallClientLike } from "../src/qiyu/wecall";

class Capture extends Writable {
  private chunks: string[] = [];
  _write(
    chunk: Buffer | string,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void
  ): void {
    this.chunks.push(chunk.toString());
    callback();
  }
  text(): string {
    return this.chunks.join("");
  }
}

class CountingClient implements QiyuClientLike, WecallClientLike {
  calls = 0;
  async post(): Promise<QiyuApiResult> {
    this.calls += 1;
    return {
      data: { list: [], id: "1" },
      raw: { code: 200, data: { list: [], id: "1" } },
      httpStatus: 200,
      durationMs: 1,
    };
  }
}

let tmpDir = "";

function writeConfig(permissions?: unknown): void {
  fs.writeFileSync(
    path.join(tmpDir, "qiyub.config.json"),
    JSON.stringify({
      defaultProfile: "test",
      profiles: {
        test: {
          baseUrl: "http://qiyukf.com",
          appKey: "key",
          appSecret: "secret",
          ...(permissions === undefined ? {} : { permissions }),
        },
      },
    }),
    "utf8"
  );
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "qiyub-guard-"));
  writeConfig();
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function deps(client: CountingClient): CliDeps & { stdout: Capture; stderr: Capture } {
  return {
    env: {},
    cwd: tmpDir,
    homeDir: tmpDir,
    stdoutIsTTY: false,
    stdout: new Capture(),
    stderr: new Capture(),
    clientFactory: () => client,
    wecallClientFactory: () => client,
  } as CliDeps & { stdout: Capture; stderr: Capture };
}

describe("CLI permission gate", () => {
  it("blocks writes by default and sends no request", async () => {
    const client = new CountingClient();
    const d = deps(client);
    const code = await runCli(
      ["ticket", "create", "--title", "t", "--content", "c", "--staffId", "1", "--uid", "u"],
      d
    );

    expect(code).toBe(3);
    expect(client.calls).toBe(0);
    const envelope = JSON.parse(d.stdout.text());
    expect(envelope.code).toBe("PERMISSION");
    expect(envelope.action).toBe("ticket.create");
    expect(envelope.reason).toContain("只读模式");
  });

  it("allows writes when the profile is readwrite", async () => {
    writeConfig({ mode: "readwrite" });
    const client = new CountingClient();
    const d = deps(client);
    const code = await runCli(
      ["ticket", "create", "--title", "t", "--content", "c", "--staffId", "1", "--uid", "u"],
      d
    );

    expect(code).toBe(0);
    expect(client.calls).toBe(1);
    expect(JSON.parse(d.stdout.text()).ok).toBe(true);
  });

  it("honours deny even in readwrite mode", async () => {
    writeConfig({ mode: "readwrite", deny: ["ticket.*"] });
    const client = new CountingClient();
    const d = deps(client);
    const code = await runCli(["ticket", "list", "--staffId", "1", "--filterId", "1"], d);

    expect(code).toBe(3);
    expect(client.calls).toBe(0);
    expect(JSON.parse(d.stdout.text()).reason).toContain("permissions.deny");
  });

  it("honours an allow-list for read operations", async () => {
    writeConfig({ allow: ["ticket.list"] });
    const client = new CountingClient();
    const d = deps(client);
    expect(await runCli(["ticket", "detail", "1"], d)).toBe(3);
    expect(client.calls).toBe(0);

    const d2 = deps(new CountingClient());
    expect(await runCli(["ticket", "list", "--staffId", "1", "--filterId", "1"], d2)).toBe(0);
  });

  it("exposes the effective policy in doctor", async () => {
    writeConfig({ mode: "readwrite", deny: ["wecall.*"] });
    const d = deps(new CountingClient());
    expect(await runCli(["doctor"], d)).toBe(0);
    const data = JSON.parse(d.stdout.text()).data;
    expect(data.permissions).toBe("readwrite deny=wecall.*");
    expect(data.permissionsConfigured).toBe(true);
  });
});
