// The cwd rule for ralph's dispatched workers was fixed in the shared agent body
// while the per-harness wake sections still carried the old rule. These tests
// stage both installs and read the rendered ralph agent and skill, so a stale
// "feature worktree" cwd rule in either harness fails here instead of reaching
// the installed package. Both installs go to workspaces under a per-process
// temp root that a file-level after() hook removes, and the checkout's own
// sources are never read as the artefact under test — only the staged trees are.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createTempRoot } from "./helpers/temp-root.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const CLI_PATH = join(ROOT, "bin", "agent-cortex.mjs");

/** Where each harness materialises the ralph agent and skill.
 * @type {Record<"pi" | "claude", { agent: string[], skill: string[] }>} */
const RENDERED = {
  pi: {
    agent: ["agents", "ralph.agent.md"],
    skill: ["skills", "workflow", "ralph", "SKILL.md"],
  },
  claude: {
    agent: ["agents", "ralph.md"],
    skill: ["skills", "ralph", "SKILL.md"],
  },
};

/** The stale rule the wake sections carried before the worktree model was
 * fixed: a stage chore's cwd was the feature worktree rather than the task
 * worktree. Each variant is checked in the rendered text.
 * @type {string[]} */
const STALE_RULES = [
  "Always set this to the feature worktree path when running stage chores",
  "ALWAYS set `cwd` to the feature worktree path when running stage chores",
  "from the parent's feature worktree",
];

/** @type {ReturnType<typeof createTempRoot>} */
const tempRoot = createTempRoot("agent-cortex-ralph-worktree-cwd-");

/** Run the CLI.
 * @param {string[]} args
 * @returns {Promise<{ exitCode: number, stdout: string, stderr: string }>} */
function runCli(args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI_PATH, ...args], { env: process.env }, (error, stdout, stderr) => {
      resolve({ exitCode: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr });
    });
  });
}

/** Stage both installs once and read their rendered ralph agent and skill.
 * @returns {Promise<Record<"pi" | "claude", { agent: string, skill: string }>>} */
let staged = null;
function stageBoth() {
  staged ??= (async () => {
    /** @type {Record<string, { agent: string, skill: string }>} */
    const rendered = {};
    for (const harness of /** @type {const} */ (["pi", "claude"])) {
      const out = await tempRoot.createWorkspace();
      const result = await runCli(["install", harness, "--output", out]);
      assert.equal(result.exitCode, 0, `install ${harness} failed: ${result.stdout}${result.stderr}`);
      rendered[harness] = {
        agent: await readFile(join(out, ...RENDERED[harness].agent), "utf-8"),
        skill: await readFile(join(out, ...RENDERED[harness].skill), "utf-8"),
      };
    }
    return /** @type {Record<"pi" | "claude", { agent: string, skill: string }>} */ (rendered);
  })();
  return staged;
}

/** Collapse whitespace, so a phrase assertion is not tied to where the file
 * happens to wrap.
 * @param {string} text
 * @returns {string} */
function flat(text) {
  return text.replace(/\s+/g, " ").trim();
}

describe("ralph's worktree cwd rule renders without the stale feature-worktree instruction", () => {
  it("keeps every stale feature-worktree cwd rule out of the rendered agent and skill", async () => {
    const { pi, claude } = await stageBoth();

    for (const [harness, { agent, skill }] of /** @type {const} */ ([["pi", pi], ["claude", claude]])) {
      for (const doc of [agent, skill]) {
        const text = flat(doc);
        for (const stale of STALE_RULES) {
          assert.ok(!text.includes(stale), `${harness} renders no stale rule: "${stale}"`);
        }
      }
    }
  });

  it("states the task worktree for task stage chores and the main checkout for settlement chores", async () => {
    const { pi, claude } = await stageBoth();

    for (const [harness, { agent, skill }] of /** @type {const} */ ([["pi", pi], ["claude", claude]])) {
      const agentText = flat(agent);
      assert.ok(
        agentText.includes("the task worktree (`.agent-cortex/worktrees/<task-id>`, branch `task/<task-id>`) for a task stage chore"),
        `${harness} agent places a task stage chore in the task worktree`,
      );
      assert.ok(
        agentText.includes("the main checkout for feature-level post-merge or housekeeping"),
        `${harness} agent places feature-level settlement in the main checkout`,
      );
      assert.ok(
        flat(skill).includes("the task worktree (`.agent-cortex/worktrees/<task-id>`, branch `task/<task-id>`) for a task stage chore"),
        `${harness} skill places a task stage chore in the task worktree`,
      );
      assert.ok(
        flat(skill).includes("the main checkout for feature-level post-merge or housekeeping"),
        `${harness} skill places feature-level settlement in the main checkout`,
      );
    }
  });
});
