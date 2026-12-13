/**
 * Three type roles, named in one place (brand/tokens.css) and reached through
 * the role classes in globals.css: .er-title (page titles), .er-readout (the
 * Stats page's readouts), .er-num (figures), .er-code (code). Everything else
 * is the body's sans. This test is what keeps a fourth face, or mono on a
 * plain word, from drifting back in: it fails on any family set outside the
 * role files.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(__dirname, "../../..");
const SRC = join(ROOT, "src");

/** The files allowed to name a family. */
const ROLE_FILES = new Set(["src/app/globals.css"]);

/**
 * Files outside the app's CSS that must set a family by hand, and why.
 */
const EXEMPT: Record<string, string> = {
  // A bare HTML page returned by an OAuth callback: no stylesheet loads there.
  "src/lib/oauth/finish.ts": "standalone HTML response",
  // next/font loads the three faces and sets the --font-* variables.
  "src/app/layout.tsx": "loads the faces",
};

/** Where the display face may set more than a page title: the Stats page. */
const READOUT_DIRS = ["src/components/ladder/", "src/app/(common)/goals/"];

/** The page-title sites: the top bar's page name and pages without one. */
const TITLE_FILES = new Set([
  "src/components/navigation/AppTopBar.tsx",
  "src/app/(common)/settings/page.tsx",
  "src/components/ladder/HexBand.tsx",
]);

const RULES: Array<{ name: string; pattern: RegExp }> = [
  { name: "a raw font-family", pattern: /font-family\s*:/ },
  { name: "a fontFamily style", pattern: /\bfontFamily\b/ },
  { name: "an arbitrary font utility", pattern: /\bfont-\[/ },
  {
    name: "a font utility in place of a role class (er-title, er-num, er-code)",
    pattern: /(?<![\w-])font-(?:mono|sans|serif|display)(?![\w-])/,
  },
  { name: "the retired er-display class (use er-title)", pattern: /\ber-display\b/ },
  { name: "a font import outside the root layout", pattern: /next\/font/ },
];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(tsx?|css)$/.test(name)) out.push(path);
  }
  return out;
}

const files = walk(SRC)
  .map((path) => ({ rel: relative(ROOT, path), path }))
  .filter(({ rel }) => !rel.includes("/__tests__/"));

function hits(pattern: RegExp, allow: (rel: string) => boolean): string[] {
  const found: string[] = [];
  for (const { rel, path } of files) {
    if (allow(rel)) continue;
    readFileSync(path, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (pattern.test(line)) found.push(`${rel}:${i + 1}: ${line.trim()}`);
      });
  }
  return found;
}

describe("font roles", () => {
  it.each(RULES)("no component sets $name", ({ pattern }) => {
    expect(
      hits(pattern, (rel) => ROLE_FILES.has(rel) || rel in EXEMPT)
    ).toEqual([]);
  });

  it("sets the display face as a title only on the page-title sites", () => {
    expect(
      hits(/\ber-title\b/, (rel) => ROLE_FILES.has(rel) || TITLE_FILES.has(rel))
    ).toEqual([]);
  });

  it("keeps the display face's readouts on the Stats page", () => {
    expect(
      hits(
        /\ber-readout\b/,
        (rel) => ROLE_FILES.has(rel) || READOUT_DIRS.some((d) => rel.startsWith(d))
      )
    ).toEqual([]);
  });

  it("names the families only in brand/tokens.css", () => {
    const config = readFileSync(join(ROOT, "tailwind.config.ts"), "utf8");
    expect(config).not.toMatch(/Michroma|Chivo|Inter\b/);
    const tokens = readFileSync(join(ROOT, "brand/tokens.css"), "utf8");
    expect(tokens).toMatch(/--er-font-display:/);
    expect(tokens).toMatch(/--er-font-sans:/);
    expect(tokens).toMatch(/--er-font-mono:/);
  });
});
