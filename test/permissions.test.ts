import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { loadConfig, resolveProfile } from "../src/config/config";
import { ConfigError, PermissionError } from "../src/errors";
import {
  assertPermission,
  matchesPermissionPattern,
  parsePermissions,
  type OperationRef,
} from "../src/permissions";

const READ: OperationRef = { id: "ticket.list", access: "read" };
const WRITE: OperationRef = { id: "ticket.create", access: "write" };

describe("permissions model", () => {
  it("defaults to readonly with no allow/deny", () => {
    expect(parsePermissions(undefined)).toEqual({
      mode: "readonly",
      allow: [],
      deny: [],
      configured: false,
    });
  });

  it("blocks writes in readonly, allows reads", () => {
    const p = parsePermissions({ mode: "readonly" });
    expect(() => assertPermission(p, READ, "test")).not.toThrow();
    expect(() => assertPermission(p, WRITE, "test")).toThrow(PermissionError);
    expect(() => assertPermission(p, WRITE, "test")).toThrow(
      /profiles\.test\.permissions\.mode = "readwrite"/
    );
  });

  it("allows writes in readwrite", () => {
    const p = parsePermissions({ mode: "readwrite" });
    expect(() => assertPermission(p, WRITE, "test")).not.toThrow();
  });

  it("deny always wins", () => {
    const p = parsePermissions({
      mode: "readwrite",
      allow: ["*"],
      deny: ["ticket.*"],
    });
    expect(() => assertPermission(p, READ, "test")).toThrow(/permissions\.deny/);
    expect(() => assertPermission(p, WRITE, "test")).toThrow(/permissions\.deny/);
  });

  it("allow-list blocks operations not listed", () => {
    const p = parsePermissions({ mode: "readwrite", allow: ["ticket.list"] });
    expect(() => assertPermission(p, READ, "test")).not.toThrow();
    expect(() => assertPermission(p, WRITE, "test")).toThrow(/allow 未包含/);
  });

  it("readonly still blocks writes that appear in allow", () => {
    const p = parsePermissions({ mode: "readonly", allow: ["ticket.create"] });
    expect(() => assertPermission(p, WRITE, "test")).toThrow(PermissionError);
  });

  it("supports wildcard, access and group patterns", () => {
    expect(matchesPermissionPattern("*", WRITE)).toBe(true);
    expect(matchesPermissionPattern("read", READ)).toBe(true);
    expect(matchesPermissionPattern("read", WRITE)).toBe(false);
    expect(matchesPermissionPattern("write.*", WRITE)).toBe(true);
    expect(matchesPermissionPattern("ticket.*", READ)).toBe(true);
    expect(matchesPermissionPattern("session.*", READ)).toBe(false);
    expect(matchesPermissionPattern("ticket.create", WRITE)).toBe(true);
    expect(matchesPermissionPattern("ticket.create", READ)).toBe(false);
  });

  it("normalizes pattern case so deny cannot be disabled by capitalization", () => {
    const p = parsePermissions({ mode: "readwrite", deny: ["TICKET.CREATE"] });
    expect(p.deny).toEqual(["ticket.create"]);
    expect(() => assertPermission(p, WRITE, "test")).toThrow(/permissions\.deny/);

    const group = parsePermissions({ mode: "readwrite", deny: ["WECALL.*"] });
    expect(() =>
      assertPermission(group, { id: "wecall.task-save", access: "write" }, "test")
    ).toThrow(/permissions\.deny/);
  });

  it("rejects invalid configuration", () => {
    expect(() => parsePermissions({ mode: "admin" })).toThrow(ConfigError);
    expect(() => parsePermissions({ allow: "ticket.list" })).toThrow(ConfigError);
    expect(() => parsePermissions({ deny: [123] })).toThrow(ConfigError);
    expect(() => parsePermissions({ allow: ["bad pattern!"] })).toThrow(ConfigError);
  });

  it("resolves permissions from a profile config", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qiyub-perm-"));
    try {
      const file = path.join(dir, "qiyub.config.json");
      fs.writeFileSync(
        file,
        JSON.stringify({
          profiles: {
            test: {
              baseUrl: "http://qiyukf.com",
              appKey: "k",
              appSecret: "s",
              permissions: { mode: "readwrite", deny: ["wecall.*"] },
            },
          },
        }),
        "utf8"
      );
      const config = loadConfig({ configPath: file, env: {}, cwd: dir });
      const profile = resolveProfile(config, "test", {});
      expect(profile.permissions.mode).toBe("readwrite");
      expect(profile.permissions.deny).toEqual(["wecall.*"]);
      expect(() =>
        assertPermission(profile.permissions, { id: "wecall.task-save", access: "write" }, "test")
      ).toThrow(/permissions\.deny/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
