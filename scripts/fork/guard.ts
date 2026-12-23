#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- The release check runs this before anything is built.
// Refuses an upstream update that dropped one of the fork's edits.
//
//   node scripts/fork/guard.ts [--upstream <ref>] [--before <ref>]
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import * as NodeUtil from "node:util";

import { explained, git, lostEdits, type LostEdit } from "./edits.ts";
import { featureOfEdits, forkReasons } from "./features.ts";

const root = NodePath.resolve(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "../..");

const isAncestor = (cwd: string, ancestor: string, ref: string) => {
  try {
    git(cwd, "merge-base", "--is-ancestor", ancestor, ref);
    return true;
  } catch {
    return false;
  }
};

/** The newest fork release that HEAD builds on. Upstream's own tags match the same pattern. */
export function lastRelease(cwd: string, upstream: string): string {
  const head = git(cwd, "rev-parse", "HEAD").trim();
  const tags = git(
    cwd,
    "for-each-ref",
    "--merged=HEAD",
    "--sort=-creatordate",
    "--count=60",
    "--format=%(refname:short) %(objectname) %(*objectname)",
    "refs/tags/v*-nightly.*",
  );
  for (const row of tags.split("\n").filter(Boolean)) {
    const [name, object, peeled] = row.split(" ");
    if ((peeled || object) !== head && !isAncestor(cwd, name!, upstream)) return name!;
  }
  return "origin/main";
}

export interface GuardResult {
  readonly before: string;
  /** Undefined when no upstream change came in since the last release. */
  readonly lost: ReadonlyArray<LostEdit> | undefined;
  readonly explained: ReadonlyMap<string, string>;
}

export function guard(
  cwd: string,
  options: { readonly upstream?: string | undefined; readonly before?: string | undefined } = {},
): GuardResult {
  const upstream = options.upstream ?? "upstream/main";
  const before = options.before ?? lastRelease(cwd, upstream);
  const oldUpstream = git(cwd, "merge-base", before, upstream).trim();
  const newUpstream = git(cwd, "merge-base", "HEAD", upstream).trim();
  if (oldUpstream === newUpstream) return { before, lost: undefined, explained: new Map() };
  const reasons = explained(cwd, before, "HEAD");
  const lost = lostEdits(cwd, { before, after: "HEAD", oldUpstream, newUpstream });
  return { before, lost: lost.filter(({ edit }) => !reasons.has(edit.id)), explained: reasons };
}

const WHY: Record<LostEdit["reason"], string> = {
  gone: "is gone",
  "file-gone": "went with its file, which upstream removed",
  "old-lines-back": "is there, but so is the upstream code it replaced",
};

function main() {
  const { values } = NodeUtil.parseArgs({
    options: { upstream: { type: "string" }, before: { type: "string" } },
  });
  const { before, lost } = guard(root, values);
  if (lost === undefined) {
    console.log(`No upstream update since ${before}, so there is nothing to lose.`);
    return 0;
  }
  if (lost.length === 0) {
    console.log(`Every fork edit in ${before} came through the upstream update.`);
    return 0;
  }
  const owners = featureOfEdits(
    lost.map(({ edit }) => edit),
    forkReasons(root),
  );
  for (const { edit, reason, lost: gone } of lost) {
    const owner = owners.get(edit);
    const name = owner === undefined ? "" : ` (${owner === "build" ? "build" : owner.id})`;
    console.error(`\n${edit.id} ${edit.path}${name}: this edit ${WHY[reason]}`);
    for (const line of gone.slice(0, 6)) console.error(`    ${line.trim()}`);
    if (gone.length > 6) console.error(`    and ${gone.length - 6} more lines`);
  }
  console.error(
    `\n${lost.length} fork edits from ${before} did not come through the upstream update.` +
      `\nPut each one back where upstream's new code needs it: git show ${before}:<path>` +
      `\nIf upstream now does the same thing itself, or the edit moved, say so in a commit message:` +
      `\n    Fork-Dropped: <id> <why, in a few words>`,
  );
  return 1;
}

if (process.argv[1] === NodeURL.fileURLToPath(import.meta.url)) process.exit(main());
