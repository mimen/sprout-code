#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A plain script that runs git and the test runner.
// Proves that taking an upstream update is painless. Each test can be started by hand:
//
//   node scripts/fork/prove.ts lost-edits <research.json> <judge.json> <controls.json>
//   node scripts/fork/prove.ts lost-features [feature...]
//   node scripts/fork/prove.ts resume-once <crashes: 1 or 2> [times] [model...]   uses a real model
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";

import { proveLostEdits } from "./lostEdits.ts";
import ts from "typescript-legacy";

import { assertClean, isAssertion, runTests, withFiles, withoutEdits } from "./checkout.ts";
import { type Edit, forkEdits, git } from "./edits.ts";
import { FEATURES, type Feature, featureOfEdits, forkReasons } from "./features.ts";
import { resumeOnce } from "./resumeOnce.ts";
import { resumeFleet } from "./resumeFleet.ts";

const root = NodePath.resolve(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "../..");

// A single hunk can bring in bindings for several unrelated features. Keep named
// imports so another feature can still load. Side-effect imports remain removable.
// A package's export map is the same thing seen from the other side.
function bindingsOnly({ path, added }: Edit): boolean {
  if (path.endsWith("/package.json"))
    return added.every((line) => /^\s*"\.\/[^"]+": "\.\/[^"]+",?$/.test(line));
  if (!added.some((line) => line.startsWith("import "))) return false;
  const { statements } = ts.createSourceFile("edit.ts", added.join("\n"), ts.ScriptTarget.Latest);
  return (
    statements.length > 0 &&
    statements.every((node) => ts.isImportDeclaration(node) && node.importClause !== undefined)
  );
}

/** A marked field or `case` that can go by itself and leave code that still parses. */
const MARKED_LINE = /^\s*(?:\w+: .+,|case .+:)\s*\/\/ fork: ([a-z][a-z0-9-]*)\s*$/;

/** The edits to take out for one feature. */
function editsOf(feature: Feature, owners: ReturnType<typeof featureOfEdits>): ReadonlyArray<Edit> {
  return [...owners].flatMap(([edit, owner]) => {
    // A test file is evidence, so losing an edit in one is not losing the feature.
    if (/\.(test|story)\.tsx?$/.test(edit.path)) return [];
    if (edit.removed.length === 0 && bindingsOnly(edit)) return [];
    if (Array.isArray(owner) && owner.includes(feature)) return [edit];

    // Git groups adjacent additions, so a hunk can hold lines of a feature other than its owner.
    // Never splice out a replacement.
    if (edit.removed.length || (feature.paths && !feature.paths.test(edit.path))) return [];
    return edit.added.flatMap((line, index) => {
      const label = MARKED_LINE.exec(line)?.[1];
      return label && feature.labels.includes(label)
        ? [{ ...edit, line: edit.line + index, added: [line] }]
        : [];
    });
  });
}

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
  for (const name of intact.failed) console.log(`  FAIL ${name}: ${intact.reasons.get(name)}`);
  for (const error of intact.errors) console.log(`  FAIL ${error}`);

  if (intact.failed.length || intact.errors.length || !intact.passed.size) return false;

  let missed = 0;
  for (const feature of features) {
    const tests = feature.tests;
    const edits = editsOf(feature, owners);
    const run =
      tests.length === 0 || edits.length === 0
        ? undefined
        : withFiles(root, withoutEdits(root, "HEAD", edits), () => runTests(root, tests));
    const broken = run?.failed.filter((name) => intact.passed.has(name)) ?? [];
    const said = (name: string) => `${name}\n      ${run?.reasons.get(name)?.slice(0, 300)}`;
    const evidence = broken.filter((name) => isAssertion(run?.reasons.get(name) ?? ""));
    const noticed = evidence.length > 0 && run?.errors.length === 0;
    if (!noticed) missed += 1;
    const why =
      tests.length === 0
        ? "no test"
        : edits.length === 0
          ? "no edit"
          : noticed
            ? `${evidence.length} of ${broken.length} failures are assertions, ${run?.passed.size} passed`
            : (run?.errors[0] ??
              (broken.length > 0
                ? "Tests broke without an assertion failing"
                : `No previously passing test failed (${run?.passed.size} passed)`));
    console.log(`${noticed ? "NOTICED" : "MISSED "} ${feature.id} (${edits.length} edits): ${why}`);
    for (const name of [...evidence, ...broken.filter((name) => !evidence.includes(name))])
      console.log(`    ${said(name)}`);
  }
  console.log(`${features.length - missed} of ${features.length} lost features noticed`);
  return missed === 0;
}

class ProofFailed extends Schema.TaggedError<ProofFailed>()("ProofFailed", {
  message: Schema.String,
}) {}
const requirePass = (passed: boolean) =>
  passed ? Effect.void : Effect.fail(new ProofFailed({ message: "Proof failed" }));
const runTrial = (trial: () => boolean | Promise<boolean>) =>
  Effect.tryPromise({
    try: async () => trial(),
    catch: (cause) => new ProofFailed({ message: String(cause) }),
  }).pipe(Effect.flatMap(requirePass));

const command = Command.make("prove").pipe(
  Command.withSubcommands([
    Command.make("resume-fleet", {}, () => runTrial(resumeFleet)),
    Command.make(
      "lost-edits",
      {
        research: Argument.String("research"),
        judge: Argument.String("judge"),
        controls: Argument.String("controls"),
      },
      ({ research, judge, controls }) =>
        proveLostEdits(root, research, judge, controls).pipe(Effect.flatMap(requirePass)),
    ),
    Command.make(
      "lost-features",
      { ids: Argument.String("feature").pipe(Argument.variadic()) },
      ({ ids }) => runTrial(() => lostFeatures(ids)),
    ),
    Command.make("feature-tests", {}, () =>
      runTrial(() => {
        const files = [...new Set(FEATURES.flatMap((feature) => feature.tests))];
        if (files.length === 0) return false;
        const result = runTests(root, files, 1);
        for (const error of [...result.errors, ...result.failed]) console.error(error);
        console.log(`${result.passed.size} fork tests passed`);
        return result.passed.size > 0 && result.errors.length === 0 && result.failed.length === 0;
      }),
    ),
    Command.make(
      "resume-once",
      {
        crashes: Argument.Literals("crashes", ["1", "2"]).pipe(Argument.withDefault("1")),
        times: Argument.Int("times").pipe(Argument.withDefault(1)),
        models: Argument.String("model").pipe(Argument.variadic()),
      },
      ({ crashes, times, models }) =>
        runTrial(() =>
          resumeOnce({
            crashes: crashes === "2" ? 2 : 1,
            claudeBinary: NodePath.join(NodeOS.homedir(), ".local/bin/claude"),
            times,
            models: models.length > 0 ? models : ["claude-haiku-5-5"],
          }),
        ),
    ),
  ]),
);
Command.run(command, { version: "0.0.0" }).pipe(
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain,
);
