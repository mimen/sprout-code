// fork: live-turn-guard -- automated agent/server turns must not fail with background_work_running
// when only global user MCP servers, skill switches, or the T3 MCP bearer token change while
// a live Claude process has background or scheduled work running.

const coreBackgroundPolicy = (policyKey: string): string | undefined => {
  try {
    const parsed = JSON.parse(policyKey) as Record<string, unknown>;
    const mcpServers = parsed.mcpServers as Record<string, unknown> | undefined;
    const t3Server = mcpServers?.["t3-code"] as
      | { readonly type?: unknown; readonly url?: unknown }
      | undefined;
    return JSON.stringify({
      environment: parsed.environment,
      runtimePolicy: parsed.runtimePolicy,
      t3Server: t3Server === undefined ? undefined : { type: t3Server.type, url: t3Server.url },
    });
  } catch {
    return undefined;
  }
};

export function forkBackgroundWorkPolicyMatches(
  createdBy: "user" | "agent" | "system",
  existingKey: string,
  nextKey: string,
): boolean {
  if (existingKey === nextKey) return true;
  if (createdBy === "user") return false;
  const existingCore = coreBackgroundPolicy(existingKey);
  return existingCore !== undefined && existingCore === coreBackgroundPolicy(nextKey);
}
