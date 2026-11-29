import crypto from "node:crypto";

/**
 * Qiyu open API signing, mirroring eainc/qiyu (PHP SDK):
 *
 *   content-md5 = UPPER(hex(md5(body)))
 *   checksum    = hex(sha1(appSecret + LOWER(hex(md5(body))) + time))
 *   query       = appKey + checksum + time
 *
 * The SDK sends the md5 header uppercase but folds it back to lowercase
 * before hashing, so we reproduce exactly that.
 */
export function md5Upper(body: string): string {
  return crypto.createHash("md5").update(body, "utf8").digest("hex").toUpperCase();
}

export function checksumFor(
  appSecret: string,
  contentMd5Upper: string,
  time: number | string
): string {
  return crypto
    .createHash("sha1")
    .update(`${appSecret}${contentMd5Upper.toLowerCase()}${time}`, "utf8")
    .digest("hex");
}

export interface SignedTarget {
  url: string;
  time: number;
  contentMd5: string;
}

export function buildSignedUrl(
  baseUrl: string,
  pathname: string,
  appKey: string,
  appSecret: string,
  body: string,
  time: number = Math.floor(Date.now() / 1000)
): SignedTarget {
  const contentMd5 = md5Upper(body);
  const checksum = checksumFor(appSecret, contentMd5, time);
  const query = new URLSearchParams({
    appKey,
    checksum,
    time: String(time),
  });
  const cleanPath = pathname.replace(/^\/+/, "");
  return {
    url: `${baseUrl}/openapi/${cleanPath}?${query.toString()}`,
    time,
    contentMd5,
  };
}
