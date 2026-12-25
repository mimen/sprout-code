// oxlint-disable effecttsgo/node-builtin-import -- A plain script that runs git and the test runner.
// Changes files in this checkout for a moment, runs something, and always puts them back.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

import { git, readFiles, type Edit } from "./edits.ts";

/** Each file with the given edits taken out, the way a bad merge would lose them. */
export function withoutEdits(
  cwd: string,
  ref: string,
  edits: ReadonlyArray<Edit>,
): ReadonlyMap<string, string> {
  const byPath = Map.groupBy(edits, (edit) => edit.path);
  const sources = readFiles(cwd, ref, byPath.keys());
  return new Map(
    [...byPath].map(([path, list]) => {
      const lines = sources.get(path)!.split("\n");
      // From the bottom up, so the line numbers above stay right.
      for (const edit of list.toSorted((left, right) => right.line - left.line)) {
        const at = edit.added.length === 0 ? edit.line : edit.line - 1;
        lines.splice(at, edit.added.length, ...edit.removed);
      }
      return [path, lines.join("\n")];
    }),
  );
}

export function assertClean(cwd: string) {
  const changed = git(cwd, "status", "--porcelain").trim();
  if (changed !== "") throw new Error(`Commit or set aside these changes first:\n${changed}`);
}

/** Runs `use` with `files` written over the checkout, then restores exactly those files. */
export function withFiles<A>(cwd: string, files: ReadonlyMap<string, string>, use: () => A): A {
  const paths = [...files.keys()];
  const restore = () => {
    if (paths.length > 0) git(cwd, "checkout", "-q", "HEAD", "--", ...paths);
  };
  const stopped = () => {
    restore();
    process.exit(130);
  };
  process.once("SIGINT", stopped);
  process.once("SIGTERM", stopped);
  try {
    for (const [path, text] of files) NodeFS.writeFileSync(NodePath.join(cwd, path), text);
    return use();
  } finally {
    restore();
    process.off("SIGINT", stopped);
    process.off("SIGTERM", stopped);
  }
}

/** The start of what the runner said went wrong, without its notices and stack trace. */
const runnerSaid = (output: string) =>
  NodeUtil.stripVTControlCharacters(output)
    .split("\n")
    .filter((line) => /\w/.test(line) && !/^\s+at |^note: |option is deprecated/.test(line))
    .slice(0, 8)
    .join("\n");

export interface TestRun {
  readonly passed: ReadonlySet<string>;
  readonly errors: ReadonlyArray<string>;
  readonly failed: ReadonlyArray<string>;
  readonly skipped: ReadonlyArray<string>;
  /** The first line of what each failed test said. */
  readonly reasons: ReadonlyMap<string, string>;
  readonly seconds: number;
}

interface JsonReport {
  readonly numUnhandledErrors?: number;
  readonly testResults: ReadonlyArray<{
    readonly name: string;
    readonly status: string;
    readonly message?: string;
    readonly assertionResults: ReadonlyArray<{
      readonly status: string;
      readonly fullName: string;
      readonly failureMessages?: ReadonlyArray<string>;
    }>;
  }>;
}

export function runTests(cwd: string, files: ReadonlyArray<string>, workers = 2): TestRun {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "fork-prove-"));
  const output = NodePath.join(folder, "report.json");
  const startedAt = performance.now();
  const run = NodeChildProcess.spawnSync(
    "vp",
    [
      "test",
      "run",
      ...files,
      `--maxWorkers=${workers}`,
      "--reporter=json",
      `--outputFile=${output}`,
    ],
    { cwd, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 },
  );
  const seconds = Math.round((performance.now() - startedAt) / 1000);
  try {
    const report: JsonReport = JSON.parse(NodeFS.readFileSync(output, "utf8"));
    const failed: Array<string> = [];
    const skipped: Array<string> = [];
    const reasons = new Map<string, string>();
    const passed = new Set<string>();
    const errors: Array<string> = [];
    if (report.numUnhandledErrors) errors.push("Unhandled errors in the test runner");
    const pending = new Set(files);
    for (const file of report.testResults) {
      const path = NodePath.relative(cwd, NodePath.resolve(cwd, file.name));
      for (const test of file.assertionResults) {
        const key = path + " > " + test.fullName;
        if (test.status === "passed" || test.status === "failed") pending.delete(path);
        if (test.status === "passed") passed.add(key);
        else if (test.status === "skipped") skipped.push(key);
        else if (test.status === "failed") {
          failed.push(key);
          reasons.set(key, test.failureMessages?.[0]?.trim().split("\n")[0] ?? "no reason given");
        }
      }
      if (
        file.status === "failed" &&
        !file.assertionResults.some((test) => test.status === "failed")
      )
        errors.push(
          `${path} did not load: ${file.message?.trim().slice(0, 700) || "no diagnostic"}`,
        );
    }
    for (const path of pending) errors.push(`No test ran in ${path}`);
    if (run.signal || run.error || run.status !== (failed.length ? 1 : 0))
      errors.push(
        `Unexpected test runner exit: ${run.error ?? run.signal ?? run.status}. ${runnerSaid(run.stderr || run.stdout)}`,
      );
    return { passed, failed, skipped, reasons, errors, seconds };
  } catch {
    // No report means the runner itself stopped, which is a failure whatever the reason.
    return {
      passed: new Set<string>(),
      failed: [],
      skipped: [],
      reasons: new Map(),
      errors: [`no test ran: ${(run.stderr || run.stdout).trim().slice(-300)}`],
      seconds,
    };
  } finally {
    NodeFS.rmSync(folder, { recursive: true, force: true });
  }
}
