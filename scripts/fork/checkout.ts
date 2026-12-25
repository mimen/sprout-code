// oxlint-disable effecttsgo/node-builtin-import -- A plain script that runs git and the test runner.
// Changes files in this checkout for a moment, runs something, and always puts them back.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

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

const linesOf = (edit: Edit) => [edit.line, edit.line + edit.added.length - 1] as const;
const isDeclaration = (node: ts.Node) =>
  ts.isVariableDeclaration(node) ||
  ts.isParameter(node) ||
  ts.isBindingElement(node) ||
  ts.isFunctionDeclaration(node);

/** The names declared only on the lines that `within` accepts, and every line a name is used on. */
function namesOn(path: string, source: string, within: (line: number) => boolean) {
  const file = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const declared = new Set<string>();
  const elsewhere = new Set<string>();
  const used = new Map<string, Array<number>>();
  const visit = (node: ts.Node) => {
    if (ts.isIdentifier(node)) {
      const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
      const { parent } = node;
      if (isDeclaration(parent) && parent.name === node) {
        (within(line) ? declared : elsewhere).add(node.text);
      } else if (
        // A property's name says nothing about a variable of the same name.
        !(ts.isPropertyAccessExpression(parent) && parent.name === node) &&
        !(ts.isPropertyAssignment(parent) && parent.name === node) &&
        !(ts.isPropertySignature(parent) && parent.name === node) &&
        !(ts.isBindingElement(parent) && parent.propertyName === node) &&
        !ts.isJsxAttribute(parent)
      )
        used.set(node.text, [...(used.get(node.text) ?? []), line]);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  // Another declaration of the same name is probably the one its remaining uses mean.
  return { declared: declared.difference(elsewhere), used };
}

/**
 * `edits`, and every other fork edit in the same files that uses a name one of them declares. No
 * merge can lose the declaration and keep the use: the type check refuses it. Left behind, the use
 * would only crash whatever the test opens.
 */
export function withUses(
  cwd: string,
  ref: string,
  edits: ReadonlyArray<Edit>,
  all: ReadonlyArray<Edit>,
): ReadonlyArray<Edit> {
  const sources = readFiles(cwd, ref, new Set(edits.map((edit) => edit.path)));
  return [...Map.groupBy(edits, (edit) => edit.path)].flatMap(([path, list]) => {
    if (!/\.tsx?$/.test(path)) return list;
    const here = all.filter((edit) => edit.path === path && edit.added.length > 0);
    let gone = [...list];
    for (;;) {
      const lost = (line: number) =>
        gone.some((edit) => {
          const [first, last] = linesOf(edit);
          return line >= first && line <= last;
        });
      const { declared, used } = namesOn(path, sources.get(path)!, lost);
      const uses = [...declared].flatMap((name) => used.get(name) ?? []).filter((at) => !lost(at));
      const more = here.filter((edit) => {
        const [first, last] = linesOf(edit);
        return uses.some((line) => line >= first && line <= last);
      });
      if (more.length === 0) return gone;
      // A whole hunk replaces any single line already taken out of it.
      gone = [
        ...gone.filter(
          (edit) =>
            !more.some((hunk) => {
              const [first, last] = linesOf(hunk);
              return edit.added.length > 0 && edit.line >= first && edit.line <= last;
            }),
        ),
        ...more,
      ];
    }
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

/**
 * Whether a test failed because what it saw was wrong. A name that no longer exists or a wait that
 * ran out says the code broke, not that anyone would notice the feature missing. A failed
 * `expect.element` says "Cannot find element". A click on something missing only times out.
 */
const isAssertion = (reason: string) =>
  /^(AssertionError|StoryFailure|VitestBrowserElementError|Error: (expect\(|Cannot find element with locator))/.test(
    reason,
  ) && !/is not a function|is not defined|Cannot read propert|timed out/i.test(reason);

/**
 * Whether a failed test shows what someone would miss. When nothing in a file of several tests can
 * find its element any more, the app itself did not open, and that says nothing about the feature.
 */
export function isEvidence(name: string, intact: TestRun, run: TestRun): boolean {
  const reason = run.reasons.get(name) ?? "";
  if (!isAssertion(reason)) return false;
  if (!reason.includes("Cannot find element")) return true;
  const file = name.slice(0, name.indexOf(" > ") + 3);
  const count = (names: Iterable<string>) =>
    [...names].filter((test) => test.startsWith(file)).length;
  return count(intact.passed) === 1 || count(run.passed) > 0;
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

/** Server tests run one at a time whatever `workers` says, unless `together`. */
export function runTests(
  cwd: string,
  files: ReadonlyArray<string>,
  workers = 2,
  together = false,
): TestRun {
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
      ...(together ? ["--fileParallelism"] : []),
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
