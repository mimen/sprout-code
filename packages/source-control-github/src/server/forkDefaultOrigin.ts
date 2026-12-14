import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";

import { parseFetchRemotes } from "./gitHubRepositoryResolution.ts";

function joinSegment(dir: string, segment: string): string {
  const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  const trimmed = dir.length > 1 ? dir.replace(/[/\\]+$/u, "") : dir;
  return trimmed === "/" ? `/${segment}` : `${trimmed}${sep}${segment}`;
}

function parentDir(dir: string): string | null {
  const trimmed = dir.length > 1 ? dir.replace(/[/\\]+$/u, "") : dir;
  const slash = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  if (slash < 0) return null;
  if (slash === 0) return trimmed === "/" ? null : "/";
  const next = trimmed.slice(0, slash);
  return next === trimmed ? null : next;
}

// Fork repos (marked by FORK.md at the checkout root) default to `origin` instead of `upstream`
// unless `gh repo set-default` wrote a `remote.<name>.gh-resolved` mark.
export const resolveForkDefaultOrigin = Effect.fn("GitHubSourceControlProvider.forkDefaultOrigin")(
  function* (input: {
    readonly cwd: string;
    readonly remotes: string;
    readonly resolved: string;
    readonly fileSystem: FileSystem.FileSystem;
  }) {
    if (input.resolved.trim().length > 0) return input.resolved;
    const remoteNames = new Set(
      parseFetchRemotes(input.remotes).map((remote) => remote.name.toLowerCase()),
    );
    if (
      !remoteNames.has("origin") ||
      (!remoteNames.has("upstream") && !remoteNames.has("github"))
    ) {
      return input.resolved;
    }
    let current: string | null = input.cwd;
    while (current !== null) {
      const hasForkDoc = yield* input.fileSystem
        .exists(joinSegment(current, "FORK.md"))
        .pipe(Effect.orElseSucceed(() => false));
      if (hasForkDoc) return "remote.origin.gh-resolved base";
      const hasGit = yield* input.fileSystem
        .exists(joinSegment(current, ".git"))
        .pipe(Effect.orElseSucceed(() => false));
      if (hasGit) return input.resolved;
      current = parentDir(current);
    }
    return input.resolved;
  },
);
