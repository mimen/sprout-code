#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A plain script that runs git and the test runner.
// Proves that taking an upstream update is painless. Each test can be started by hand:
//
//   node scripts/fork/prove.ts lost-features [feature...]
//   node scripts/fork/prove.ts resume-once <crashes: 1 or 2> [times] [model...]   uses a real model
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import { assertClean, runTests, withFiles, withoutEdits } from "./checkout.ts";
import { forkEdits, git } from "./edits.ts";
import { FEATURES, featureOfEdits, forkReasons } from "./features.ts";
import { resumeOnce } from "./resumeOnce.ts";

const root = NodePath.resolve(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "../..");

/** Takes each feature's edits out of upstream's files and expects its own tests to notice. */
function lostFeatures(only: ReadonlyArray<string>): boolean {
  assertClean(root);
  const upstream = git(root, "merge-base", "HEAD", "upstream/main").trim();
  const owners = featureOfEdits(forkEdits(root, upstream, "HEAD"), forkReasons(root));
  const features = FEATURES.filter((feature) => only.length === 0 || only.includes(feature.id));
  for (const id of only)
    if (!features.some((feature) => feature.id === id)) throw new Error("Unknown feature: " + id);
  if (!features.length) throw new Error("No features selected");
  const exists = (path: string) => NodeFS.existsSync(NodePath.join(root, path));

  const files = [...new Set(features.flatMap((feature) => feature.tests))];
  for (const path of files) if (!exists(path)) throw new Error("Missing test: " + path);
  if (!files.length) throw new Error("No tests selected");
  const intact = runTests(root, files);
  console.log(
    `Nothing removed: ${intact.passed.size} passed, ${intact.failed.length} failed, ${intact.seconds} s`,
  );
  for (const name of [...intact.failed, ...intact.errors]) console.log(`  FAIL ${name}`);

  if (intact.failed.length || intact.errors.length || !intact.passed.size) return false;

  let missed = 0;
  for (const feature of features) {
    const tests = feature.tests;
    // A test file is evidence, so losing an edit in one is not losing the feature.
    const edits = [...owners]
      .filter(
        ([edit, owner]) =>
          Array.isArray(owner) &&
          owner.includes(feature) &&
          !/\.(test|story)\.tsx?$/.test(edit.path),
      )
      .map(([edit]) => edit);
    const run =
      tests.length === 0 || edits.length === 0
        ? undefined
        : withFiles(root, withoutEdits(root, "HEAD", edits), () => runTests(root, tests));
    const evidence = run?.failed.find((name) => intact.passed.has(name));
    const noticed = evidence !== undefined && run?.errors.length === 0;
    if (!noticed) missed += 1;
    const why =
      tests.length === 0
        ? "no test"
        : edits.length === 0
          ? "no edit"
          : noticed
            ? evidence
            : (run?.errors[0] ?? `No previously passing test failed (${run?.passed.size} passed)`);
    console.log(`${noticed ? "NOTICED" : "MISSED "} ${feature.id} (${edits.length} edits): ${why}`);
  }
  console.log(`${features.length - missed} of ${features.length} lost features noticed`);
  return missed === 0;
}

const [command, ...rest] = process.argv.slice(2);
const tests: Record<string, (args: ReadonlyArray<string>) => boolean | Promise<boolean>> = {
  "lost-features": lostFeatures,
  "feature-tests": () => {
    const files = [...new Set(FEATURES.flatMap((feature) => feature.tests))];
    if (files.length === 0) return false;
    const result = runTests(root, files, 1);
    for (const error of [...result.errors, ...result.failed]) console.error(error);
    console.log(`${result.passed.size} fork tests passed`);
    return result.passed.size > 0 && result.errors.length === 0 && result.failed.length === 0;
  },
  "resume-once": ([crashes = "1", times = "1", ...models]) =>
    crashes !== "1" && crashes !== "2"
      ? false
      : resumeOnce({
          crashes: crashes === "2" ? 2 : 1,
          claudeBinary: NodePath.join(NodeOS.homedir(), ".local/bin/claude"),
          times: Number(times),
          models: models.length > 0 ? models : ["claude-haiku-5-5"],
        }),
};
const test = command === undefined ? undefined : tests[command];
if (test === undefined) {
  console.error(`Usage: node scripts/fork/prove.ts ${Object.keys(tests).join(" | ")}`);
  process.exit(2);
}
process.exit((await test(rest)) ? 0 : 1);
