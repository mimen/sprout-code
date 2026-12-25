#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A plain script that runs git and the test runner.
// Proves that taking an upstream update is painless. Each test can be started by hand:
//
//   node scripts/fork/prove.ts lost-edits <research.json> <judge.json> <controls.json>
//   node scripts/fork/prove.ts lost-features [--by-file] [feature...]
//   node scripts/fork/prove.ts upstream-kept [--before <ref>] [--after <ref>] [--upstream <ref>]
//   node scripts/fork/prove.ts landed-once <bare origin> <main before the update>
//   node scripts/fork/prove.ts closed <practice clone> <full clone> <the practice copy's nightly>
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
import * as Flag from "effect/cli/Flag";

import { proveLostEdits } from "./lostEdits.ts";
import {
  assertClean,
  editsOf,
  isEvidence,
  runTests,
  withFiles,
  withoutEdits,
  withUses,
} from "./checkout.ts";
import { forkEdits, git } from "./edits.ts";
import { FEATURES, featureOfEdits, forkReasons } from "./features.ts";
import { resumeOnce } from "./resumeOnce.ts";
import { resumeFleet } from "./resumeFleet.ts";
import { answersIn, landings, thrownAway } from "./update.ts";

const root = NodePath.resolve(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "../..");

/**
 * Takes each feature's edits out of upstream's files and expects its own tests to notice. `byFile`
 * then does it one file at a time, to show which hooks no test would miss. That never fails.
 */
function lostFeatures(only: ReadonlyArray<string>, byFile = false): boolean {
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

  if (byFile) {
    for (const feature of features) {
      const groups = Map.groupBy(editsOf(feature, owners), (edit) => edit.path);
      let seen = 0;
      for (const [path, own] of groups) {
        const edits = withUses(root, "HEAD", own, [...owners.keys()]);
        // No app imports another, so only its own tests and the real server can see its edits.
        const app = /^apps\/[^/]+\//.exec(path)?.[0];
        const tests = feature.tests.filter(
          (test) => app === undefined || test.startsWith(app) || test.startsWith("scripts/"),
        );
        if (tests.length === 0) {
          console.log(`UNSEEN ${feature.id} ${path} (${edits.length} edits): no test of this app`);
          continue;
        }
        const run = withFiles(root, withoutEdits(root, "HEAD", edits), () => runTests(root, tests));
        const by = run.failed.find(
          (name) => intact.passed.has(name) && isEvidence(name, intact, run),
        );
        if (by !== undefined) seen += 1;
        const broke = run.failed.length + run.errors.length;
        console.log(
          `${by !== undefined ? "SEEN  " : broke > 0 ? "BROKE " : "UNSEEN"} ${feature.id} ${path} (${edits.length} edits)${by === undefined ? "" : `: ${by}`}`,
        );
      }
      console.log(`${feature.id}: an assertion sees ${seen} of ${groups.size} files`);
    }
    return true;
  }

  let missed = 0;
  for (const feature of features) {
    if (feature.labels.length === 0) {
      console.log(`OWN     ${feature.id}: only in the fork's own files, which no update touches`);
      continue;
    }
    const tests = feature.tests;
    const edits = withUses(root, "HEAD", editsOf(feature, owners), [...owners.keys()]);
    const run =
      tests.length === 0 || edits.length === 0
        ? undefined
        : withFiles(root, withoutEdits(root, "HEAD", edits), () => runTests(root, tests));
    const broken = run?.failed.filter((name) => intact.passed.has(name)) ?? [];
    const said = (name: string) => `${name}\n      ${run?.reasons.get(name)?.slice(0, 300)}`;
    const evidence = broken.filter((name) => run !== undefined && isEvidence(name, intact, run));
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

/** Whether an update brought in everything upstream changed. A fork edit on the same line may differ. */
function upstreamKept(before: string, after: string, upstream: string): boolean {
  const { total, missing } = thrownAway(root, { before, after, upstream });
  for (const { id, path, problem, lines } of missing) {
    console.log(`MISSING ${id} ${path}: ${problem}`);
    for (const line of lines.slice(0, 6)) console.log(`    ${line.trim()}`);
  }
  console.log(`${missing.length} of ${total} upstream changes did not come through as written`);
  if (missing.length > 0)
    console.log(
      "Put each one back, with the fork's edit on it. If the fork leaves it out on purpose, or has it\nin another form, say so in a commit message:\n    Upstream-Dropped: <id> <why, in a few words>",
    );
  return missing.length === 0;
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
      {
        ids: Argument.String("feature").pipe(Argument.variadic()),
        byFile: Flag.Boolean("by-file").pipe(Flag.withDefault(false)),
      },
      ({ ids, byFile }) => runTrial(() => lostFeatures(ids, byFile)),
    ),
    Command.make(
      "upstream-kept",
      {
        before: Flag.String("before").pipe(Flag.withDefault("HEAD^1")),
        after: Flag.String("after").pipe(Flag.withDefault("HEAD")),
        upstream: Flag.String("upstream").pipe(Flag.withDefault("upstream/main")),
      },
      ({ before, after, upstream }) => runTrial(() => upstreamKept(before, after, upstream)),
    ),
    Command.make(
      "landed-once",
      { origin: Argument.String("origin"), before: Argument.String("before") },
      ({ origin, before }) =>
        runTrial(() => {
          const values = landings(origin, before);
          console.log(`main moved ${values.length} times since ${before}: ${values.join(", ")}`);
          return values.length === 1;
        }),
    ),
    Command.make(
      "closed",
      {
        clone: Argument.String("clone"),
        source: Argument.String("source"),
        nightly: Argument.String("nightly"),
      },
      ({ clone, source, nightly }) =>
        runTrial(() => {
          const answers = answersIn(clone, source, nightly);
          for (const answer of answers.slice(0, 10)) console.log(`CAN READ ${answer}`);
          console.log(`${answers.length} commits and trees from after ${nightly} are in reach`);
          return answers.length === 0;
        }),
    ),
    Command.make("feature-tests", {}, () =>
      runTrial(() => {
        const files = [
          ...new Set(FEATURES.flatMap((feature) => [...feature.tests, ...(feature.also ?? [])])),
        ];
        if (files.length === 0) return false;
        const result = runTests(root, files, 1);
        for (const error of result.errors) console.error(error);
        for (const name of result.failed) console.error(`${name}: ${result.reasons.get(name)}`);
        for (const name of result.skipped) console.log(`Skipped: ${name}`);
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
