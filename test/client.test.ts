import { extractData } from "../src/qiyu/client";

describe("qiyu response unwrapping", () => {
  it("unwraps data when present", () => {
    expect(extractData({ code: 200, data: { list: [] } })).toEqual({ list: [] });
  });

  it("parses the JSON string message used by template APIs", () => {
    expect(
      extractData({
        code: 200,
        message: '[{"id":4957772,"name":"默认类型","status":1}]',
      })
    ).toEqual([{ id: 4957772, name: "默认类型", status: 1 }]);
  });

  it("parses object messages too", () => {
    expect(extractData({ code: 200, message: '{"templateId":1}' })).toEqual({
      templateId: 1,
    });
  });

  it("leaves plain messages alone", () => {
    expect(extractData({ code: 200, message: "ok" })).toBeUndefined();
    expect(extractData({ code: 200, message: "{not json" })).toBeUndefined();
  });
});
