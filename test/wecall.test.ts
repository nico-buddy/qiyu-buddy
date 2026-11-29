import crypto from "node:crypto";

import { wecallSignature } from "../src/qiyu/wecall";

const SECRET = "AAAA1111BBBB2222CCCC3333DDDD4444";

describe("wecall signing", () => {
  it("matches a fixed HMAC-SHA256 vector", () => {
    expect(
      wecallSignature(SECRET, "1700000000123", '{"taskId":1}')
    ).toBe("deabe5ece24825ab40613a7276f88353a681897e2d55a225b0128a17216bba3f");
  });

  it("sorts query values by key before signing", () => {
    const timestamp = "1700000000123";
    const body = "{}";
    const sorted = wecallSignature(SECRET, timestamp, body, { b: "2", a: "1" });
    const expected = crypto
      .createHmac("sha256", SECRET)
      .update(timestamp + "12" + body, "utf8")
      .digest("hex");
    expect(sorted).toBe(expected);
  });
});
