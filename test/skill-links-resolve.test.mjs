// Every relative markdown link inside a shipped skill must resolve in the
// install that ships it. A skill that hands a sub-task to a sibling names that
// sibling by relative link, and a reader on another machine has no copy of this
// checkout to fall back on: a link to a skill directory that was renamed or
// moved exits ENOENT and the handoff is silently lost.
//
// Both installs are staged through the CLI into a workspace under a per-process
// temp root, so only the text a consumer receives is read. The two installers
// arrange skills differently — pi keeps the grouping directory, claude flattens
// and rewrites each link — which is why the check resolves each target against
// the staged tree instead of against an authored path shape.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createTempRoot } from "./helpers/temp-root.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const CLI_PATH = join(ROOT, "bin", "agent-cortex.mjs");

/** @type {ReturnType<typeof createTempRoot>} */
const tempRoot = createTempRoot("agent-cortex-skill-links-");

/** Both harnesses ship skills, so both get the check.
 * @type {("pi" | "claude")[]} */
const HARNESSES = ["pi", "claude"];

/** A markdown link target. @type {RegExp} */
const LINK_RE = /\]\(([^)\s]+)\)/g;

/** A target with a scheme, an absolute path, or a bare anchor names something
 * this install does not stage. @type {RegExp} */
const NON_RELATIVE_RE = /^(?:[a-z][a-z0-9+.-]*:|\/|#)/i;

/** Run the CLI.
 * @param {string[]} args
 * @returns {Promise<{ exitCode: number, stdout: string, stderr: string }>} */
function runCli(args) {
  return new Promise((done) => {
    execFile(process.execPath, [CLI_PATH, ...args], { env: process.env }, (error, stdout, stderr) => {
      done({ exitCode: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr });
    });
  });
}

/** Every file below `dir`, absolute.
 * @param {string} dir
 * @returns {Promise<string[]>} */
async function listFiles(dir) {
  /** @type {string[]} */
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(full)));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

/** Stage one install through the CLI and return its output dir.
 * @param {"pi" | "claude"} harness
 * @returns {Promise<string>} */
async function stageInstall(harness) {
  const out = await tempRoot.createWorkspace();
  const result = await runCli(["install", harness, "--output", out]);
  assert.equal(result.exitCode, 0, `install ${harness} --output failed: ${result.stdout}${result.stderr}`);
  return out;
}

/** Every relative link target in `content`, without its anchor.
 * @param {string} content
 * @returns {string[]} */
function relativeTargets(content) {
  /** @type {string[]} */
  const targets = [];
  for (const match of content.matchAll(LINK_RE)) {
    if (NON_RELATIVE_RE.test(match[1])) continue;
    targets.push(match[1].split("#")[0]);
  }
  return targets;
}

describe("shipped skill links", () => {
  for (const harness of HARNESSES) {
    it(`${harness}: every relative markdown link in a shipped skill resolves in the install`, async () => {
      const out = await stageInstall(harness);
      const staged = (await listFiles(join(out, "skills"))).filter((file) => file.endsWith(".md"));
      assert.ok(staged.length > 0, `expected the ${harness} install to ship skill markdown`);

      const shipped = new Set(await listFiles(out));
      /** @type {string[]} */
      const problems = [];
      for (const file of staged) {
        const content = await readFile(file, "utf-8");
        for (const target of relativeTargets(content)) {
          const resolved = resolve(dirname(file), target);
          if (!shipped.has(resolved)) {
            problems.push(`${relative(out, file)} → ${target} (resolved ${relative(out, resolved)})`);
          }
        }
      }

      assert.deepEqual(problems, [], `links that resolve to nothing in the ${harness} install:\n${problems.join("\n")}`);
    });
  }
});
