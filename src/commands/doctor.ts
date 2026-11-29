import { maskSecret } from "../config/config";
import { describePermissions } from "../permissions";
import { TEMPLATE_LIST_PATH } from "../qiyu/client";
import type { CommandContext, CommandResult } from "./types";

export async function runDoctorCommand(ctx: CommandContext): Promise<CommandResult> {
  const result = await ctx.client.post(TEMPLATE_LIST_PATH, { status: -1 });
  const count = countTemplates(result.data);

  return {
    action: "doctor",
    data: {
      configPath: ctx.config.configPath,
      profile: ctx.profile.name,
      baseUrl: ctx.profile.baseUrl,
      host: ctx.profile.host,
      appKey: maskSecret(ctx.profile.appKey),
      appKeySource: ctx.profile.appKeySource,
      appSecretSource: ctx.profile.appSecretSource,
      timeoutMs: ctx.profile.timeoutMs,
      permissions: describePermissions(ctx.profile.permissions),
      permissionsConfigured: ctx.profile.permissions.configured,
      templateCount: count,
      reachable: true,
    },
  };
}

function countTemplates(data: unknown): number {
  if (Array.isArray(data)) return data.length;
  if (data !== null && typeof data === "object") {
    const container = data as Record<string, unknown>;
    for (const key of ["list", "templates", "items", "templateList"]) {
      const value = container[key];
      if (Array.isArray(value)) return value.length;
    }
    if (typeof container.total === "number") return container.total;
  }
  return 0;
}
