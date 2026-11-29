import http from "node:http";
import type { AddressInfo } from "node:net";

import type { ResolvedProfile } from "../src/config/config";
import { NetworkError, UpstreamError } from "../src/errors";
import { DEFAULT_PERMISSIONS } from "../src/permissions";
import { extractData, QiyuClient } from "../src/qiyu/client";
import { WecallClient, wecallSignature } from "../src/qiyu/wecall";

interface SeenRequest {
  url?: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function makeProfile(baseUrl: string): ResolvedProfile {
  return {
    name: "test",
    baseUrl,
    host: new URL(baseUrl).host,
    appKey: "test-app-key",
    appSecret: "AAAA1111BBBB2222CCCC3333DDDD4444",
    appKeySource: "config",
    appSecretSource: "config",
    timeoutMs: 2000,
    permissions: { ...DEFAULT_PERMISSIONS },
  };
}

async function withServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
  run: (baseUrl: string, seen: SeenRequest[]) => Promise<void>
): Promise<void> {
  const seen: SeenRequest[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => {
      seen.push({
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      handler(req, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${address.port}`, seen);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

describe("real HTTP client paths", () => {
  it("signs the URL and unwraps data", async () => {
    await withServer(
      (_req, res) => json(res, 200, { code: 200, data: { list: [{ id: 1 }] } }),
      async (baseUrl, seen) => {
        const result = await new QiyuClient(makeProfile(baseUrl)).post("v2/ticket/list", {
          staffId: 1,
        });
        expect(result.data).toEqual({ list: [{ id: 1 }] });
        expect(seen[0]?.url).toContain("/openapi/v2/ticket/list?");
        expect(seen[0]?.url).toContain("appKey=test-app-key");
        expect(seen[0]?.headers["content-md5"]).toBeDefined();
        expect(JSON.parse(seen[0]?.body ?? "{}")).toEqual({ staffId: 1 });
      }
    );
  });

  it("rejects a business error even with HTTP 200", async () => {
    await withServer(
      (_req, res) => json(res, 200, { code: 500, message: "boom" }),
      async (baseUrl) => {
        await expect(
          new QiyuClient(makeProfile(baseUrl)).post("v2/ticket/list", {})
        ).rejects.toThrow(UpstreamError);
      }
    );
  });

  it("rejects non-JSON and HTTP error responses", async () => {
    await withServer(
      (_req, res) => {
        res.writeHead(200, { "content-type": "text/plain" });
        res.end("not json");
      },
      async (baseUrl) => {
        await expect(
          new QiyuClient(makeProfile(baseUrl)).post("v2/ticket/list", {})
        ).rejects.toThrow(/不是合法 JSON/);
      }
    );

    await withServer(
      (_req, res) => json(res, 503, { code: 503, message: "down" }),
      async (baseUrl) => {
        await expect(
          new QiyuClient(makeProfile(baseUrl)).post("v2/ticket/list", {})
        ).rejects.toThrow(/down/);
      }
    );
  });

  it("maps connection failures to NetworkError", async () => {
    const client = new QiyuClient(makeProfile("http://127.0.0.1:1"));
    await expect(client.post("v2/ticket/list", {})).rejects.toThrow(NetworkError);
  });

  it("parses a JSON string stored in data", () => {
    expect(extractData({ code: 200, data: '[{"id":1}]' })).toEqual([{ id: 1 }]);
    expect(extractData({ code: 200, data: "plain text" })).toBe("plain text");
  });
});

describe("wecall HTTP path", () => {
  it("uses dedicated headers, no /openapi/ prefix and the shared signer", async () => {
    await withServer(
      (_req, res) => json(res, 200, { code: 0, data: { taskId: 8 } }),
      async (baseUrl, seen) => {
        const result = await new WecallClient(makeProfile(baseUrl)).post("wecall/v1/task/startTiming", {
          taskId: 8,
        });
        const request = seen[0];
        expect(request?.url).toBe("/wecall/v1/task/startTiming");
        expect(request?.headers["x-ys-apikey"]).toBe("test-app-key");
        const timestamp = String(request?.headers["x-ys-time"]);
        expect(request?.headers["x-ys-signature"]).toBe(
          wecallSignature("AAAA1111BBBB2222CCCC3333DDDD4444", timestamp, request?.body ?? "")
        );
        expect(result.data).toEqual({ taskId: 8 });
      }
    );
  });

  it("rejects a business failure with HTTP 200", async () => {
    await withServer(
      (_req, res) => json(res, 200, { code: 500, msg: "外呼失败" }),
      async (baseUrl) => {
        await expect(
          new WecallClient(makeProfile(baseUrl)).post("wecall/v1/task/startTiming", { taskId: 8 })
        ).rejects.toThrow(/外呼失败/);
      }
    );
  });
});
