import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";

import { UpstreamError } from "../src/errors";
import { runCli, type CliDeps } from "../src/main";
import type { QiyuApiResult, QiyuClientLike } from "../src/qiyu/client";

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

class FakeClient implements QiyuClientLike {
  constructor(private readonly data: unknown) {}

  async post(): Promise<QiyuApiResult> {
    return {
      data: this.data,
      raw: { code: 200, data: this.data },
      httpStatus: 200,
      durationMs: 1,
    };
  }
}

class FailingClient implements QiyuClientLike {
  async post(): Promise<QiyuApiResult> {
    throw new UpstreamError("boom", { httpStatus: 500, apiCode: 500 });
  }
}

let tmpDir = "";

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "qiyub-cli-"));
  fs.writeFileSync(
    path.join(tmpDir, "qiyub.config.json"),
    JSON.stringify({
      defaultProfile: "test",
      profiles: {
        test: {
          baseUrl: "http://qiyukf.com",
          appKey: "key",
          appSecret: "secret",
        },
      },
    }),
    "utf8"
  );
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function deps(client: QiyuClientLike): CliDeps & { stdout: Capture; stderr: Capture } {
  return {
    env: {},
    cwd: tmpDir,
    homeDir: tmpDir,
    stdoutIsTTY: false,
    stdout: new Capture(),
    stderr: new Capture(),
    clientFactory: () => client,
  } as CliDeps & { stdout: Capture; stderr: Capture };
}

describe("qiyub cli", () => {
  it("prints help", async () => {
    const d = deps(new FakeClient({}));
    const code = await runCli(["--help"], d);
    expect(code).toBe(0);
    expect(d.stdout.text()).toContain("七鱼工单模板 CLI");
  });

  it("prints version", async () => {
    const d = deps(new FakeClient({}));
    expect(await runCli(["--version"], d)).toBe(0);
    expect(d.stdout.text().trim()).toBe("qiyub 0.1.0");
  });

  it("returns exit code 2 for unknown commands", async () => {
    const d = deps(new FakeClient({}));
    const code = await runCli(["nope"], d);
    expect(code).toBe(2);

    const envelope = JSON.parse(d.stdout.text());
    expect(envelope.ok).toBe(false);
    expect(envelope.code).toBe("USAGE");
  });

  it("wraps template list in the JSON envelope", async () => {
    const d = deps(new FakeClient({ list: [{ id: 1, name: "模板A", status: 1 }] }));
    const code = await runCli(["template", "list"], d);
    expect(code).toBe(0);

    const envelope = JSON.parse(d.stdout.text());
    expect(envelope.ok).toBe(true);
    expect(envelope.command).toBe("template");
    expect(envelope.action).toBe("list");
    expect(envelope.profile).toBe("test");
    expect(envelope.host).toBe("qiyukf.com");
    expect(envelope.data.count).toBe(1);
    expect(envelope.data.items[0].templateId).toBe(1);
  });

  it("runs doctor", async () => {
    const d = deps(new FakeClient({ list: [{ id: 1 }, { id: 2 }] }));
    const code = await runCli(["doctor"], d);
    expect(code).toBe(0);

    const envelope = JSON.parse(d.stdout.text());
    expect(envelope.data.profile).toBe("test");
    expect(envelope.data.templateCount).toBe(2);
    expect(envelope.data.reachable).toBe(true);
    expect(envelope.data.appKey).toBe("***");
  });

  it("maps upstream failures to exit code 1", async () => {
    const d = deps(new FailingClient());
    const code = await runCli(["template", "fields", "1"], d);
    expect(code).toBe(1);

    const envelope = JSON.parse(d.stdout.text());
    expect(envelope.ok).toBe(false);
    expect(envelope.code).toBe("UPSTREAM");
    expect(envelope.upstream.httpStatus).toBe(500);
  });
});
