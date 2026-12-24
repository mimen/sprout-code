// oxlint-disable effecttsgo/node-builtin-import -- A plain script that runs git and the test runner.
// Changes files in this checkout for a moment, runs something, and always puts them back.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import ts from "typescript-legacy";

import { git, readFiles, type Edit } from "./edits.ts";
import type { Feature, featureOfEdits } from "./features.ts";

const plain = (line: string) => line.replace(/\s*\/\/ ?fork:.*$/, "").trim();

/**
 * Whether an edit only makes names available: imports, exported declarations, a package's export
 * map. Without them every file that uses the names stops loading, which the type check reports and
 * which says nothing about the feature. The hooks that use them are what has to be missed. An
 * import for its side effects is such a hook.
 */
function namesOnly({ path, added, removed }: Edit): boolean {
  if (removed.length > 0)
    return (
      added.some((line) => line.startsWith("export ")) &&
      added
        .filter((line) => !/^\s*\/\//.test(line))
        .map((line) => plain(line).replace(/^export /, ""))
        .join("\n") === removed.map(plain).join("\n")
    );
  if (path.endsWith("/package.json"))
    return added.every((line) => /^\s*"\.\/[^"]+": "\.\/[^"]+",?$/.test(line));
  if (!added.some((line) => /^(import|export) /.test(line))) return false;
  const { statements } = ts.createSourceFile("edit.tsx", added.join("\n"), ts.ScriptTarget.Latest);
  return (
    statements.length > 0 &&
    statements.every((node) =>
      ts.isImportDeclaration(node)
        ? node.importClause !== undefined
        : ts.isExportDeclaration(node) ||
          (ts.canHaveModifiers(node) &&
            node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword) === true),
    )
  );
}

/** A marked field or `case` that can go by itself and leave code that still parses. */
const MARKED_LINE = /^\s*(?:\w+: .+,|case .+:)\s*\/\/ fork: ([a-z][a-z0-9-]*)\s*$/;

/** The edits to take out for one feature. */
export function editsOf(
  feature: Feature,
  owners: ReturnType<typeof featureOfEdits>,
): ReadonlyArray<Edit> {
  return [...owners].flatMap(([edit, owner]) => {
    // A test file is evidence, so losing an edit in one is not losing the feature.
    if (/\.(test|story)\.tsx?$/.test(edit.path) || namesOnly(edit)) return [];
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

export interface TestRun {
  readonly passed: ReadonlySet<string>;
  readonly errors: ReadonlyArray<string>;
  readonly failed: ReadonlyArray<string>;
  /** The first line of what each failed test said. */
  readonly reasons: ReadonlyMap<string, string>;
  readonly seconds: number;
}

/**
 * Whether a test failed because what it saw was wrong. A name that no longer exists or a wait that
 * ran out says the code broke, not that anyone would notice the feature missing. A failed
 * `expect.element` says "Cannot find element". A click on something missing only times out.
 */
export const isAssertion = (reason: string) =>
  /^(AssertionError|StoryFailure|VitestBrowserElementError|Error: (expect\(|Cannot find element with locator))/.test(
    reason,
  ) && !/is not a function|is not defined|Cannot read propert|timed out/i.test(reason);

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
        else if (test.status === "failed") {
          failed.push(key);
          const said = (test.failureMessages ?? []).map((text) => text.trim().split("\n")[0]!);
          reasons.set(key, said.find(isAssertion) ?? said[0] ?? "no reason given");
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
      errors.push(`Unexpected test runner exit: ${run.error ?? run.signal ?? run.status}`);
    return { passed, failed, reasons, errors, seconds };
  } catch {
    // No report means the runner itself stopped, which is a failure whatever the reason.
    return {
      passed: new Set<string>(),
      failed: [],
      reasons: new Map(),
      errors: [`no test ran: ${(run.stderr || run.stdout).trim().slice(-300)}`],
      seconds,
    };
  } finally {
    NodeFS.rmSync(folder, { recursive: true, force: true });
  }
}
