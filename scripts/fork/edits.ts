// oxlint-disable effecttsgo/node-builtin-import -- The release check runs this before anything is built.
// The fork's edits inside upstream's files, and which of them an upstream merge dropped.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";

import ts from "typescript-legacy";

export interface Edit {
  /** Stable while the edit's own lines stay the same. */
  readonly id: string;
  readonly path: string;
  readonly line: number;
  readonly added: ReadonlyArray<string>;
  readonly removed: ReadonlyArray<string>;
}

export interface LostEdit {
  readonly edit: Edit;
  /** The fork lines that are gone, or upstream's old lines that came back. */
  readonly lost: ReadonlyArray<string>;
  readonly reason: "gone" | "file-gone" | "old-lines-back";
}

/** Written by a generator that has its own check, so a merge rebuilds them. */
const GENERATED = [/\.gen\.ts$/, /\/agentContextBudget\.json$/, /(^|\/)pnpm-lock\.yaml$/];
export const isGenerated = (path: string) => GENERATED.some((pattern) => pattern.test(path));

export function git(cwd: string, ...args: ReadonlyArray<string>): string {
  return NodeChildProcess.execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

const lines = (text: string) => text.split("\n").filter((line) => line !== "");

/** Contents of many files at one commit, in one git process. A missing file is absent. */
export function readFiles(cwd: string, ref: string, paths: Iterable<string>): Map<string, string> {
  const wanted = [...new Set(paths)];
  const found = new Map<string, string>();
  if (wanted.length === 0) return found;
  const out = NodeChildProcess.execFileSync("git", ["cat-file", "--batch"], {
    cwd,
    input: wanted.map((path) => `${ref}:${path}\n`).join(""),
    maxBuffer: 1024 * 1024 * 1024,
  });
  let at = 0;
  for (const path of wanted) {
    const end = out.indexOf(10, at);
    const header = out.toString("utf8", at, end);
    at = end + 1;
    if (header.endsWith(" missing")) continue;
    const size = Number(header.split(" ").at(-1));
    found.set(path, out.toString("utf8", at, at + size));
    at += size + 1;
  }
  return found;
}

const editId = (path: string, added: ReadonlyArray<string>, removed: ReadonlyArray<string>) =>
  NodeCrypto.createHash("sha256")
    .update([path, ...added, "\0", ...removed].map((line) => line.trim()).join("\n"))
    .digest("hex")
    .slice(0, 10);

/** The fork's edits in files upstream also has: `upstream` against `fork`. */
export function forkEdits(cwd: string, upstream: string, fork: string): ReadonlyArray<Edit> {
  const diff = git(
    cwd,
    "diff",
    "-U0",
    "--no-renames",
    "--no-color",
    "--no-ext-diff",
    "--diff-filter=M",
    upstream,
    fork,
  );
  const edits: Array<Edit> = [];
  let path = "";
  let hunk: { line: number; added: Array<string>; removed: Array<string> } | undefined;
  const flush = () => {
    if (hunk === undefined) return;
    edits.push({ id: editId(path, hunk.added, hunk.removed), path, ...hunk });
    hunk = undefined;
  };
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      flush();
      path = "";
    } else if (path === "" && line.startsWith("+++ b/")) {
      path = line.slice(6).replace(/\t$/, "");
    } else if (line.startsWith("@@ ")) {
      flush();
      hunk = { line: Number(/\+(\d+)/.exec(line)?.[1] ?? 0), added: [], removed: [] };
    } else if (hunk !== undefined && line.startsWith("+")) {
      hunk.added.push(line.slice(1));
    } else if (hunk !== undefined && line.startsWith("-")) {
      hunk.removed.push(line.slice(1));
    }
  }
  flush();
  return edits;
}

type Counts = Map<string, number>;
const bump = (counts: Counts, key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);

const COMMENT_LINE = /^(\/\/|\/\*|\*|\{\/\*|<!--|#(?!!))/;
/** A line as compared: without indentation, and without the `// fork: <feature>` mark at its end. */
const plain = (line: string) => line.replace(/\s*\/\/ ?fork:.*$/, "").trim();
/** Lines whose loss changes nothing: blank, only punctuation, or only a comment. */
export const isSignificant = (line: string) =>
  /\w/.test(plain(line)) && !COMMENT_LINE.test(line.trim());

const lineCounts = (source: string): Counts => {
  const counts: Counts = new Map();
  for (const line of source.split("\n")) bump(counts, plain(line));
  return counts;
};

const isScript = (path: string) => /\.[cm]?[jt]sx?$/.test(path);
const isTest = (path: string) => /\.(test|story|e2e)\.[jt]sx?$|\/testkit\//.test(path);

interface Token {
  readonly kind: "word" | "other";
  readonly text: string;
}

interface Script {
  /** Every word in code, and how often. Comments don't count. */
  readonly words: Counts;
  /** Names declared here and not exported, which a tidy-up may rename. */
  readonly locals: ReadonlySet<string>;
  /** The code as tokens with local names blanked, so renames and reformatting read the same. */
  readonly shape: string;
  readonly tokensByLine: ReadonlyMap<number, ReadonlyArray<Token>>;
}

const SEPARATOR = "\u0001";
const BLANK = "$";

/** Trailing commas and wrapping parentheses come and go with the formatter. */
const shapeOf = (tokens: ReadonlyArray<Token>, locals: ReadonlySet<string>) =>
  SEPARATOR +
  tokens
    .filter((token) => !/^[,()]$/.test(token.text))
    .map((token) => (token.kind === "word" && locals.has(token.text) ? BLANK : token.text))
    .join(SEPARATOR) +
  SEPARATOR;

function script(path: string, source: string): Script {
  const file = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const locals = new Set<string>();
  const addName = (name: ts.BindingName) => {
    if (ts.isIdentifier(name)) {
      locals.add(name.text);
      return;
    }
    for (const element of name.elements) {
      // `{ given: own }` declares `own`. `{ given }` still names someone else's property.
      if (
        ts.isBindingElement(element) &&
        (element.propertyName !== undefined || ts.isArrayBindingPattern(name))
      )
        addName(element.name);
    }
  };
  const words: Counts = new Map();
  const tokens: Array<Token> = [];
  const tokensByLine = new Map<number, Array<Token>>();
  const visit = (node: ts.Node, exported: boolean) => {
    if ((ts.isVariableDeclaration(node) || ts.isParameter(node)) && !exported) addName(node.name);
    const children = node.getChildren(file);
    if (children.length > 0) {
      const inExport =
        ts.isVariableStatement(node) &&
        node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true;
      const passOn = ts.isVariableDeclarationList(node) || node.kind === ts.SyntaxKind.SyntaxList;
      for (const child of children) visit(child, inExport || (exported && passOn));
      return;
    }
    const raw = node.getText(file);
    if (raw === "") return;
    const isText = ts.isStringLiteralLike(node) || ts.isJsxText(node);
    const token: Token = isText
      ? { kind: "word", text: node.text.trim() }
      : { kind: /^[A-Za-z_$][\w$]*$/.test(raw) ? "word" : "other", text: raw };
    if (token.text === "") return;
    tokens.push(token);
    if (token.kind === "word") bump(words, token.text);
    const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
    const known = tokensByLine.get(line);
    if (known === undefined) tokensByLine.set(line, [token]);
    else known.push(token);
  };
  visit(file, false);
  return { words, locals, shape: shapeOf(tokens, locals), tokensByLine };
}

function occurrences(haystack: string, needle: string): number {
  let count = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1))
    count += 1;
  return count;
}

interface Version {
  readonly lines: Counts;
  readonly script: Script | undefined;
}

/** Parsed only when asked: most lines are found as written. */
function version(path: string, source: string | undefined): Version {
  let parsed: Script | undefined;
  return {
    lines: source === undefined ? new Map() : lineCounts(source),
    get script() {
      if (source === undefined || !isScript(path)) return undefined;
      parsed ??= script(path, source);
      return parsed;
    },
  };
}

interface Versions {
  /** Upstream's file the fork's edit was written against, and the newer one it has to survive. */
  readonly oldUpstream: Version;
  readonly newUpstream: Version;
  readonly before: Version;
  readonly after: Version;
}

/** How many there should be now: the fork's own, on top of however many upstream has today. */
const expected = (count: (version: Version) => number, at: Versions) =>
  count(at.before) - count(at.oldUpstream) + count(at.newUpstream);

const survives = (count: (version: Version) => number, at: Versions) =>
  count(at.after) >= Math.max(1, expected(count, at));

interface ForkLine {
  readonly text: string;
  readonly number: number;
}

const forkLines = (edit: Edit): ReadonlyArray<ForkLine> =>
  edit.added
    .map((text, index) => ({ text, number: edit.line + index }))
    .filter((line) => isSignificant(line.text));

const tokensOf = (line: ForkLine, at: Versions) =>
  at.before.script?.tokensByLine.get(line.number) ?? [];

/** Words on a line that upstream's file never had, other than names local to the file. */
function forkWords(line: ForkLine, at: Versions): ReadonlyArray<string> {
  const { before, oldUpstream } = at;
  const own = tokensOf(line, at)
    .filter((token) => token.kind === "word" && token.text.length > 1)
    .map((token) => token.text)
    .filter((word) => !oldUpstream.script?.words.has(word) && !before.script!.locals.has(word));
  return [...new Set(own)];
}

/** Whether one fork line is still there, as written or tidied up. */
function lineSurvives(line: ForkLine, at: Versions): boolean {
  const text = plain(line.text);
  if (survives((version) => version.lines.get(text) ?? 0, at)) return true;
  if (at.after.script === undefined || at.before.script === undefined) return false;
  const wordCount = (word: string) => (version: Version) => version.script?.words.get(word) ?? 0;
  const words = forkWords(line, at);
  if (words.length > 0) return words.every((word) => survives(wordCount(word), at));
  const tokens = tokensOf(line, at);
  // A later line of a multi-line string has no token of its own, so only its text can match.
  if (tokens.length === 0) return false;
  if (!tokens.some((token) => token.kind === "word")) return true;
  const { locals } = at.before.script;
  const shape = shapeOf(tokens, locals);
  return survives((v) => (v.script === undefined ? 0 : occurrences(v.script.shape, shape)), at);
}

/** Lines the fork took out that are back, other than ones upstream added itself. */
const returned = (edit: Edit, at: Versions) =>
  edit.removed.filter((line) => {
    const text = plain(line);
    if (!isSignificant(line) || text.length < 12) return false;
    const count = (version: Version) => version.lines.get(text) ?? 0;
    const upstreamAdded = Math.max(0, count(at.newUpstream) - count(at.oldUpstream));
    return count(at.after) > count(at.before) + upstreamAdded;
  });

export interface Merge {
  /** The fork before the merge, and the result. */
  readonly before: string;
  readonly after: string;
  /** The upstream commit each of them contains. */
  readonly oldUpstream: string;
  readonly newUpstream: string;
}

/** Every fork edit in `before` that `after` no longer has. */
export function lostEdits(cwd: string, merge: Merge): ReadonlyArray<LostEdit> {
  const edits = forkEdits(cwd, merge.oldUpstream, merge.before).filter(
    (edit) => !isGenerated(edit.path),
  );
  const paths = new Set(edits.map((edit) => edit.path));
  const renamed = new Map<string, string>();
  for (const row of lines(
    git(
      cwd,
      "diff",
      "-M",
      "--name-status",
      "--diff-filter=R",
      merge.oldUpstream,
      merge.newUpstream,
    ),
  )) {
    const [, from, to] = row.split("\t");
    if (from !== undefined && to !== undefined && paths.has(from)) renamed.set(from, to);
  }
  const nowAt = (path: string) => renamed.get(path) ?? path;

  const oldUpstream = readFiles(cwd, merge.oldUpstream, paths);
  const before = readFiles(cwd, merge.before, paths);
  const newUpstream = readFiles(cwd, merge.newUpstream, [...paths].map(nowAt));
  const after = readFiles(cwd, merge.after, [...paths].map(nowAt));

  const cache = new Map<string, Versions>();
  const versions = (path: string): Versions => {
    const known = cache.get(path);
    if (known !== undefined) return known;
    const made: Versions = {
      oldUpstream: version(path, oldUpstream.get(path)),
      before: version(path, before.get(path)),
      newUpstream: version(nowAt(path), newUpstream.get(nowAt(path))),
      after: version(nowAt(path), after.get(nowAt(path))),
    };
    cache.set(path, made);
    return made;
  };

  const suspects: Array<LostEdit> = [];
  for (const edit of edits) {
    const at = versions(edit.path);
    const gone = forkLines(edit).filter((line) => !lineSurvives(line, at));
    if (gone.length > 0) {
      suspects.push({
        edit,
        lost: gone.map((line) => line.text),
        reason: after.has(nowAt(edit.path)) ? "gone" : "file-gone",
      });
      continue;
    }
    const back = returned(edit, at);
    if (back.length > 0) suspects.push({ edit, lost: back, reason: "old-lines-back" });
  }
  let upstreamFiles: ReadonlySet<string> | undefined;
  /** Upstream's own files that use a word now. The fork's files and tests can't hold a moved edit. */
  const filesUsing = (word: string) => {
    upstreamFiles ??= new Set(
      lines(git(cwd, "ls-tree", "-r", "--name-only", merge.newUpstream)).filter(
        (path) => isScript(path) && !isTest(path),
      ),
    );
    const found = NodeChildProcess.spawnSync("git", ["grep", "-lFw", "-e", word, merge.after], {
      cwd,
      encoding: "utf8",
      maxBuffer: 1024 * 1024 * 1024,
    });
    return lines(found.stdout ?? "")
      .map((line) => line.slice(line.indexOf(":") + 1))
      .filter((path) => upstreamFiles!.has(path));
  };
  const elsewhere = new Map<string, Versions>();
  const at = (path: string): Versions => {
    const known = elsewhere.get(path);
    if (known !== undefined) return known;
    const read = (ref: string) => version(path, readFiles(cwd, ref, [path]).get(path));
    const made: Versions = {
      oldUpstream: read(merge.oldUpstream),
      before: read(merge.before),
      newUpstream: read(merge.newUpstream),
      after: read(merge.after),
    };
    elsewhere.set(path, made);
    return made;
  };
  /** Upstream often splits a file, and the edit follows its code into another one. */
  const moved = ({ edit, reason }: LostEdit): boolean => {
    if (reason === "old-lines-back") return false;
    const here = versions(edit.path);
    return forkLines(edit)
      .filter((line) => !lineSurvives(line, here))
      .every((line) => {
        const words = forkWords(line, here);
        // Without a word of the fork's own, a line could match anywhere and proves no move.
        if (words.length === 0) return false;
        return words.every((word) =>
          filesUsing(word).some((path) => {
            if (path === nowAt(edit.path)) return false;
            const count = (version: Version) => version.script?.words.get(word) ?? 0;
            // More than upstream's own use and the fork's earlier edits there account for.
            return count(at(path).after) > Math.max(0, expected(count, at(path)));
          }),
        );
      });
  };
  return suspects.filter((suspect) => !moved(suspect));
}

/**
 * What commit messages say was dropped on purpose, by edit or by file:
 * `Fork-Dropped: <edit id or path> <why>`.
 */
export function explained(cwd: string, before: string, after: string): ReadonlyMap<string, string> {
  const messages = git(cwd, "log", "--format=%B", `${before}..${after}`);
  return new Map(
    [...messages.matchAll(/^Fork-Dropped: (\S+) (\S.{9,})$/gm)].map((match) => [
      match[1]!,
      match[2]!,
    ]),
  );
}

export const isExplained = (reasons: ReadonlyMap<string, string>, edit: Edit) =>
  reasons.has(edit.id) || reasons.has(edit.path);
