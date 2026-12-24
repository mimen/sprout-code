// fork: branding
// oxlint-disable effecttsgo/node-builtin-import -- Reads upstream's source files, as the bundlers do.
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";

const root = NodePath.resolve(import.meta.dirname, "../../..");
const brand = NodeModule.createRequire(import.meta.url)("../bundler/brand.fork.cjs") as {
  readonly brandSource: (code: string, filename: string) => string;
  readonly brandSwaps: Readonly<Record<string, readonly (readonly [string, string])[]>>;
  readonly brandModules: Readonly<Record<string, string>>;
};

it.each(Object.keys(brand.brandSwaps))(
  "draws the sprout where upstream draws its mark in %s",
  (file) => {
    const path = NodePath.join(root, file);
    const code = brand.brandSource(NodeFS.readFileSync(path, "utf8"), path);
    for (const [upstream, sprout] of brand.brandSwaps[file]!) {
      expect(code).toContain(sprout);
      expect(code).not.toContain(upstream);
    }
  },
);

it.each(Object.entries(brand.brandModules))(
  "hands out everything upstream exports from %s",
  (file, replacement) => {
    const upstream = NodeFS.readFileSync(NodePath.join(root, file), "utf8");
    const names = [...upstream.matchAll(/^export (?:function|const|class) (\w+)/gm)].map(
      ([, name]) => name!,
    );
    expect(names).not.toEqual([]);
    for (const name of names) expect(replacement).toMatch(new RegExp(`\\b${name}\\b`));
  },
);
