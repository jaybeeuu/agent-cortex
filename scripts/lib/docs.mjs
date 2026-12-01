// Files a staged install ships verbatim from the package root.
//
// Skills are installed onto machines that have no copy of this checkout, so a
// skill that reads a repository file — write-a-skill and refactor-skill both read
// docs/skills/skill-anatomy.md, and review-report runs the feedback writer at
// scripts/lib/feedback.mjs — needs that file inside the install. The list is
// derived from token-map.json rather than declared again here: a `paths` entry
// whose relative path sits under a shipped root is a file an install must
// contain, so the token map stays the single source of where the install puts it.
//
// The copies are verbatim, and no token substitution runs over them. A shipped doc
// therefore must not print a substitution token: one that needs to teach the
// syntax describes the wrapper in words (see the tool-reference section of the
// anatomy guide). test/installed-docs.test.mjs fails when a shipped doc carries
// one, because the materialised plugin must contain no literal token.
//
// Zero dependencies so it runs on the CI Node (20) and local Node alike.

import { copyFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isFile } from "./fs.mjs";

/**
 * The package-relative roots whose `paths` entries name a file an install ships.
 * `docs/` carries the documents a skill reads; `scripts/lib/` carries the shared
 * modules a shipped skill script runs.
 */
const SHIPPED_ROOTS = ["docs/", "scripts/lib/"];

/**
 * Package-relative paths of the files an install ships, sorted.
 * @param {import("./compose-agent.mjs").TokenMap} tokenMap
 * @returns {string[]}
 */
export function shippedFiles(tokenMap) {
  const files = new Set();
  for (const entry of Object.values(tokenMap.paths ?? {})) {
    if (entry === null || typeof entry !== "object") continue;
    for (const spec of Object.values(entry)) {
      if (spec === null || typeof spec !== "object") continue;
      const { relative } = /** @type {{ relative?: unknown }} */ (spec);
      if (typeof relative === "string" && SHIPPED_ROOTS.some((root) => relative.startsWith(root))) {
        files.add(relative);
      }
    }
  }
  return [...files].sort();
}

/**
 * Copy every shipped file from the package root into the staged tree, at the same
 * relative path. A missing source is a hard error: the token map points a skill
 * at a file the install would otherwise not contain.
 *
 * There is no single destination to return: `files` is what the caller reports,
 * and each entry is both the package-relative source and the install-relative
 * destination, so a `docs/` file and a `scripts/lib/` module land at their own
 * paths under `output`.
 * @param {{ root: string, output: string, dryRun?: boolean,
 *           tokenMap: import("./compose-agent.mjs").TokenMap }} options
 * @returns {Promise<{ files: string[] }>}
 */
export async function installShippedFiles({ root, output, dryRun = false, tokenMap }) {
  /** @type {string[]} */
  const files = [];
  for (const relative of shippedFiles(tokenMap)) {
    const from = join(root, relative);
    if (!(await isFile(from))) {
      throw new Error(
        `token-map.json points a skill at ${relative}, but ${from} does not exist — ship the file or drop the path entry`,
      );
    }
    if (!dryRun) {
      const to = join(output, relative);
      await mkdir(dirname(to), { recursive: true });
      await copyFile(from, to);
    }
    files.push(relative);
  }
  return { files };
}
