import { buildSignedUrl, checksumFor, md5Upper } from "../src/qiyu/sign";

describe("qiyu signing", () => {
  it("hashes the body with uppercase md5", () => {
    expect(md5Upper('{"status":-1}')).toBe("A8D8A102E41171928F373DC04805CF68");
    expect(md5Upper('{"templateId":6099400}')).toBe("3CDD86BF28699EA3554A112263797AA7");
  });

  it("computes checksum from appSecret + lowercase md5 + time", () => {
    expect(
      checksumFor(
        "AAAA1111BBBB2222CCCC3333DDDD4444",
        "A8D8A102E41171928F373DC04805CF68",
        1700000000
      )
    ).toBe("0333225c4d42f1127de1020bf15353457c1c00b6");

    expect(
      checksumFor(
        "AAAA1111BBBB2222CCCC3333DDDD4444",
        "3CDD86BF28699EA3554A112263797AA7",
        1700000000
      )
    ).toBe("ec16c54c51045ca35252fdd019f5ef1e28bc6501");
  });

  it("builds the /openapi URL with appKey/checksum/time query", () => {
    const signed = buildSignedUrl(
      "http://qiyukf.com",
      "v2/ticket/template/list",
      "test-app-key",
      "test-secret",
      '{"status":-1}',
      1700000000
    );

    expect(signed.url).toContain("http://qiyukf.com/openapi/v2/ticket/template/list?");
    expect(signed.url).toContain("appKey=test-app-key");
    expect(signed.url).toContain("time=1700000000");
    expect(signed.url).toContain(
      `checksum=${checksumFor("test-secret", signed.contentMd5, 1700000000)}`
    );
  });

  it("trims leading slashes from the path", () => {
    const signed = buildSignedUrl(
      "http://qiyukf.com",
      "/v2/ticket/template/fields",
      "k",
      "s",
      "{}",
      1
    );
    expect(signed.url).toContain("/openapi/v2/ticket/template/fields?");
  });
});
