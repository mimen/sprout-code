// fork: live-turn-guard -- tests forkBackgroundWorkPolicyMatches for automated turns during background work.
import { assert, it } from "@effect/vitest";

import { claudeEffectiveQueryPolicyKey } from "./ClaudeAdapter.ts";
import { forkBackgroundWorkPolicyMatches } from "./forkClaudeBackgroundPolicy.ts";

const basePolicy = {
  permissionMode: "bypassPermissions" as const,
  tools: { type: "preset" as const, preset: "claude_code" as const },
  allowedTools: ["mcp__t3-code__*"],
  allowDangerouslySkipPermissions: true as const,
  installPermissionCallback: false,
};

const t3Server = (auth = "Bearer token-1", url = "http://127.0.0.1:4100/mcp") => ({
  "t3-code": {
    type: "http" as const,
    url,
    headers: { Authorization: auth },
    timeout: 65 * 60 * 1_000,
  },
});

it("allows automated turns across global MCP server and skill changes while refusing human, permission, and account changes", () => {
  const existing = claudeEffectiveQueryPolicyKey(basePolicy, {
    environmentKey: JSON.stringify([["GH_TOKEN", "github.com/work"]]),
    mcpServers: t3Server(),
  });
  const withAddedMcpAndSkill = claudeEffectiveQueryPolicyKey(basePolicy, {
    environmentKey: JSON.stringify([["GH_TOKEN", "github.com/work"]]),
    mcpServers: {
      ...t3Server("Bearer token-2"),
      "cua-driver": { type: "stdio", command: "cua-driver", args: [], env: {} },
    },
    sdkSettings: {
      skillOverrides: { "some-skill": "off" },
    },
  });

  // Automated inter-agent and server turns keep running on the live process.
  assert.isTrue(forkBackgroundWorkPolicyMatches("agent", existing, withAddedMcpAndSkill));
  assert.isTrue(forkBackgroundWorkPolicyMatches("system", existing, withAddedMcpAndSkill));

  // Human user turns keep upstream's refusal so newly configured MCP tools are not silently absent.
  assert.isFalse(forkBackgroundWorkPolicyMatches("user", existing, withAddedMcpAndSkill));

  // Permission mode, account identity, and T3 MCP endpoint URL changes still refuse even for automated turns.
  const changedPermission = claudeEffectiveQueryPolicyKey(
    { ...basePolicy, permissionMode: "plan" },
    {
      environmentKey: JSON.stringify([["GH_TOKEN", "github.com/work"]]),
      mcpServers: t3Server(),
    },
  );
  assert.isFalse(forkBackgroundWorkPolicyMatches("agent", existing, changedPermission));

  const changedAccount = claudeEffectiveQueryPolicyKey(basePolicy, {
    environmentKey: JSON.stringify([["GH_TOKEN", "github.com/other"]]),
    mcpServers: t3Server(),
  });
  assert.isFalse(forkBackgroundWorkPolicyMatches("agent", existing, changedAccount));

  const changedT3Url = claudeEffectiveQueryPolicyKey(basePolicy, {
    environmentKey: JSON.stringify([["GH_TOKEN", "github.com/work"]]),
    mcpServers: t3Server("Bearer token-1", "http://127.0.0.1:4200/mcp"),
  });
  assert.isFalse(forkBackgroundWorkPolicyMatches("agent", existing, changedT3Url));
});
