import crypto from "node:crypto";

import type { ResolvedProfile } from "../config/config";
import { UpstreamError } from "../errors";
import type { QiyuApiResult } from "./client";
import { extractData, request } from "./client";
import { VERSION } from "../version";

export interface WecallClientLike {
  post(
    pathname: string,
    payload: Record<string, unknown>,
    timeoutMs?: number
  ): Promise<QiyuApiResult>;
}

/**
 * Wecall uses a different auth scheme from the rest of the OpenAPI:
 *   X-YS-APIKEY / X-YS-TIME / X-YS-SIGNATURE (HMAC-SHA256 over
 *   timestamp + sorted query values + raw body), millisecond time,
 *   and no `/openapi/` URL prefix.
 */
export class WecallClient implements WecallClientLike {
  constructor(private readonly profile: ResolvedProfile) {}

  async post(
    pathname: string,
    payload: Record<string, unknown>,
    timeoutMs?: number
  ): Promise<QiyuApiResult> {
    const started = Date.now();
    const body = JSON.stringify(payload ?? {});
    const timestamp = String(Date.now());
    const signature = crypto
      .createHmac("sha256", this.profile.appSecret)
      .update(timestamp + body, "utf8")
      .digest("hex");
    const url = `${this.profile.baseUrl}/${pathname.replace(/^\/+/, "")}`;

    const response = await request(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-YS-APIKEY": this.profile.appKey,
        "X-YS-TIME": timestamp,
        "X-YS-SIGNATURE": signature,
        "user-agent": `Angelalign (${process.platform}; node/${process.version}) qiyub/${VERSION}`,
      },
      body,
      timeoutMs: timeoutMs ?? this.profile.timeoutMs,
    });

    let parsed: unknown;
    try {
      parsed = JSON.parse(response.bodyText);
    } catch {
      throw new UpstreamError(`外呼接口响应不是合法 JSON（HTTP ${response.status}）`, {
        httpStatus: response.status,
        uri: url,
      });
    }
    if (parsed === null || typeof parsed !== "object") {
      throw new UpstreamError(`外呼接口响应结构异常（HTTP ${response.status}）`, {
        httpStatus: response.status,
        uri: url,
      });
    }

    const raw = parsed as Record<string, unknown>;
    if (response.status >= 400) {
      const message = firstString(raw, ["msg", "Message", "message"]);
      throw new UpstreamError(message ?? `外呼接口 HTTP ${response.status}`, {
        httpStatus: response.status,
        apiCode: firstCode(raw),
        apiMessage: message,
        uri: url,
      });
    }

    return {
      data: extractData(raw),
      raw,
      httpStatus: response.status,
      durationMs: Date.now() - started,
    };
  }
}

/** Exposed for deterministic signature tests. */
export function wecallSignature(
  secret: string,
  timestamp: string,
  body: string,
  queryValues: string[] = []
): string {
  const sorted = [...queryValues].sort();
  return crypto
    .createHmac("sha256", secret)
    .update(timestamp + sorted.join("") + body, "utf8")
    .digest("hex");
}

function firstString(record: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim() !== "") return value;
  }
  return undefined;
}

function firstCode(record: Record<string, unknown>): number | string | undefined {
  for (const key of ["code", "Code"]) {
    const value = record[key];
    if (typeof value === "number" || typeof value === "string") return value;
  }
  return undefined;
}

