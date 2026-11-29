import http from "node:http";
import https from "node:https";

import type { ResolvedProfile } from "../config/config";
import {
  NetworkError,
  QiyuError,
  TimeoutError,
  UpstreamError,
} from "../errors";
import { buildSignedUrl } from "./sign";

export interface QiyuApiResult {
  data: unknown;
  raw: Record<string, unknown>;
  httpStatus: number;
  durationMs: number;
}

export interface QiyuClientLike {
  post(
    pathname: string,
    payload: Record<string, unknown>,
    timeoutMs?: number
  ): Promise<QiyuApiResult>;
}

export const TEMPLATE_LIST_PATH = "v2/ticket/template/list";
export const TEMPLATE_FIELDS_PATH = "v2/ticket/template/fields";

export class QiyuClient implements QiyuClientLike {
  constructor(private readonly profile: ResolvedProfile) {}

  async post(
    pathname: string,
    payload: Record<string, unknown>,
    timeoutMs?: number
  ): Promise<QiyuApiResult> {
    const started = Date.now();
    const body = JSON.stringify(payload ?? {});
    const signed = buildSignedUrl(
      this.profile.baseUrl,
      pathname,
      this.profile.appKey,
      this.profile.appSecret,
      body
    );

    const response = await request(signed.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-md5": signed.contentMd5,
        "user-agent": userAgent(),
        date: new Date().toUTCString(),
      },
      body,
      timeoutMs: timeoutMs ?? this.profile.timeoutMs,
    });

    let parsed: unknown;
    try {
      parsed = JSON.parse(response.bodyText);
    } catch {
      throw new UpstreamError(
        `七鱼响应不是合法 JSON（HTTP ${response.status}）`,
        {
          httpStatus: response.status,
          uri: signed.url.split("?")[0],
        }
      );
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new UpstreamError(`七鱼响应结构异常（HTTP ${response.status}）`, {
        httpStatus: response.status,
        uri: signed.url.split("?")[0],
      });
    }

    const raw = parsed as Record<string, unknown>;
    if (response.status >= 400) {
      throw new UpstreamError(apiMessage(raw) ?? `七鱼接口 HTTP ${response.status}`, {
        httpStatus: response.status,
        apiCode: apiCode(raw),
        apiMessage: apiMessage(raw),
        uri: signed.url.split("?")[0],
      });
    }

    const code = raw.code;
    if (code !== undefined && Number(code) !== 200) {
      throw new UpstreamError(
        apiMessage(raw) ?? `七鱼接口业务失败 code=${String(code)}`,
        {
          httpStatus: response.status,
          apiCode: apiCode(raw),
          apiMessage: apiMessage(raw),
          uri: signed.url.split("?")[0],
        }
      );
    }

    return {
      data: extractData(raw),
      raw,
      httpStatus: response.status,
      durationMs: Date.now() - started,
    };
  }
}

/**
 * Qiyu's template APIs put the payload in `message` as a JSON string
 * (e.g. message = "[{...},{...}]"), while other endpoints use `data`.
 */
export function extractData(raw: Record<string, unknown>): unknown {
  if (raw.data !== undefined) {
    // Ipcc list and some session APIs wrap JSON in a `data` string.
    if (typeof raw.data === "string") {
      const trimmed = raw.data.trim();
      if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
        try {
          return JSON.parse(trimmed);
        } catch {
          return raw.data;
        }
      }
    }
    return raw.data;
  }
  const message = raw.message;
  if (typeof message === "string") {
    const trimmed = message.trim();
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try {
        return JSON.parse(trimmed);
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export interface HttpResponse {
  status: number;
  bodyText: string;
}

export interface HttpOptions {
  method: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}

export function request(url: string, options: HttpOptions): Promise<HttpResponse> {
  const target = new URL(url);
  const isHttps = target.protocol === "https:";

  return new Promise<HttpResponse>((resolve, reject) => {
    const requestOptions: https.RequestOptions = {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (isHttps ? 443 : 80),
      path: `${target.pathname}${target.search}`,
      method: options.method,
      headers: options.headers,
      timeout: options.timeoutMs,
    };

    const transport = isHttps ? https : http;
    const req = transport.request(requestOptions, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer | string) => chunks.push(Buffer.from(chunk)));
      res.on("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          bodyText: Buffer.concat(chunks).toString("utf8"),
        })
      );
      res.on("error", (err) =>
        reject(new NetworkError(`读取七鱼响应失败: ${err.message}`))
      );
    });

    req.on("timeout", () => {
      req.destroy(new TimeoutError(`请求七鱼超时 ${options.timeoutMs}ms`));
    });

    req.on("error", (err: NodeJS.ErrnoException) => {
      if (err instanceof QiyuError) {
        reject(err);
        return;
      }
      const cause = err.code ? `${err.code}: ${err.message}` : err.message;
      if (err.code === "ETIMEDOUT" || /timeout/i.test(err.message)) {
        reject(new TimeoutError(`请求七鱼超时 ${options.timeoutMs}ms`));
        return;
      }
      reject(new NetworkError(`请求七鱼失败: ${cause}`));
    });

    req.write(options.body);
    req.end();
  });
}

function apiCode(body: Record<string, unknown>): number | string | undefined {
  const value = body.Code ?? body.code;
  if (typeof value === "number" || typeof value === "string") return value;
  return undefined;
}

function apiMessage(body: Record<string, unknown>): string | undefined {
  const value = body.Message ?? body.message;
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function userAgent(): string {
  return `Angelalign (${process.platform}; node/${process.version}) qiyub/0.1.0`;
}
