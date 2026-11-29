import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  candidateConfigPaths,
  loadConfig,
  pickProfileName,
  resolveProfile,
  maskSecret,
} from "../src/config/config";
import { ConfigError } from "../src/errors";

let tmpDirs: string[] = [];

function writeConfig(config: unknown): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qiyub-config-"));
  tmpDirs.push(dir);
  fs.writeFileSync(path.join(dir, "qiyub.config.json"), JSON.stringify(config), "utf8");
  return dir;
}

afterEach(() => {
  for (const dir of tmpDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  tmpDirs = [];
});

const BASE = {
  defaultProfile: "test",
  profiles: {
    test: {
      baseUrl: "http://qiyukf.com/",
      appKey: "key-test",
      appSecret: "secret-test",
      timeoutMs: 1234,
    },
    online: {
      baseUrl: "http://qiyukf.com",
      appKey: "key-online",
      appSecretEnv: "QIYUB_TEST_ONLINE_SECRET",
    },
  },
};

describe("config", () => {
  it("loads profiles and resolves the default", () => {
    const cwd = writeConfig(BASE);
    const config = loadConfig({ env: {}, cwd, homeDir: cwd, platform: "linux" });
    expect(pickProfileName(config)).toBe("test");

    const profile = resolveProfile(config, "test", {});
    expect(profile.baseUrl).toBe("http://qiyukf.com");
    expect(profile.host).toBe("qiyukf.com");
    expect(profile.appKey).toBe("key-test");
    expect(profile.appSecret).toBe("secret-test");
    expect(profile.appKeySource).toBe("config");
    expect(profile.timeoutMs).toBe(1234);
  });

  it("lets env override inline credentials", () => {
    const cwd = writeConfig(BASE);
    const config = loadConfig({ env: {}, cwd, homeDir: cwd, platform: "linux" });
    const profile = resolveProfile(config, "test", { QIYUB_APP_SECRET: "from-env" });
    expect(profile.appSecret).toBe("from-env");
    expect(profile.appSecretSource).toBe("env:QIYUB_APP_SECRET");
  });

  it("resolves appSecretEnv", () => {
    const cwd = writeConfig(BASE);
    const config = loadConfig({ env: {}, cwd, homeDir: cwd, platform: "linux" });
    const profile = resolveProfile(config, "online", {
      QIYUB_TEST_ONLINE_SECRET: "online-secret",
    });
    expect(profile.appSecret).toBe("online-secret");
    expect(profile.appSecretSource).toBe("env:QIYUB_TEST_ONLINE_SECRET");
  });

  it("fails when a referenced env var is empty", () => {
    const cwd = writeConfig(BASE);
    const config = loadConfig({ env: {}, cwd, homeDir: cwd, platform: "linux" });
    expect(() => resolveProfile(config, "online", {})).toThrow(ConfigError);
  });

  it("rejects unknown profiles", () => {
    const cwd = writeConfig(BASE);
    const config = loadConfig({ env: {}, cwd, homeDir: cwd, platform: "linux" });
    expect(() => pickProfileName(config, "nope")).toThrow(/未知 profile/);
  });

  it("rejects configs without profiles", () => {
    const cwd = writeConfig({ profiles: {} });
    expect(() => loadConfig({ env: {}, cwd, homeDir: cwd, platform: "linux" })).toThrow(
      /profiles 为空/
    );
  });

  it("masks secrets for display", () => {
    expect(maskSecret("AAAA1111BBBB2222CCCC3333DDDD4444")).toBe(
      `AAAA${"*".repeat(24)}4444`
    );
    expect(maskSecret("short")).toBe("*****");
  });

  it("uses the injected env for user config paths", () => {
    const paths = candidateConfigPaths("/work", "/home/u", "linux", {
      XDG_CONFIG_HOME: "/custom-xdg",
    });
    expect(paths[2]).toBe(path.join("/custom-xdg", "qiyub", "config.json"));
  });

  it("reports the explicit config path when it is missing", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qiyub-missing-"));
    try {
      expect(() =>
        loadConfig({ configPath: path.join(dir, "nope.json"), env: {}, cwd: dir, homeDir: dir })
      ).toThrow(/指定的配置文件不存在/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
