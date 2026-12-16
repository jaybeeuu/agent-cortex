// ralph's idle watch is forked at install time, not written twice: the policy is
// authored once (`agents/ralph/agent.md`, `## Idle watch`), its detail once
// (`skills/workflow/ralph/REFERENCE.md`, `## Idle Watch`), and only the mechanism
// differs — `idle_watch` on pi, Claude Code's built-in `ScheduleWakeup` on claude.
// The mechanism's name reaches the agent through its authored tool set, so the
// prose states only what both do and never a call shape.
//
// These tests stage both installs and read the rendered files, so a harness that
// loses its mechanism, or a shared section that starts naming one, fails here.
// Both installs go to workspaces under a per-process temp root that a file-level
// after() hook removes, and the checkout's own sources are never read as the
// artefact under test — only the staged trees are.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createTempRoot } from "./helpers/temp-root.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const CLI_PATH = join(ROOT, "bin", "agent-cortex.mjs");

const REFERENCE_HEADING = "## Idle Watch";
const AGENT_HEADING = "## Idle watch";
const WAKE_HEADING = "## Wake mechanism";
const IDLE_WATCH_HEADING = "## Background idle watch";
const FALLBACK_HEADING = "### No mechanism in this session";

/** Where each harness materialises the two authored homes: pi keeps the grouped
 * source layout, claude flattens one directory per skill. The ralph agent is a
 * flat file on both, named per harness.
 * @type {Record<"pi" | "claude", { agent: string[], reference: string[] }>} */
const RENDERED = {
  pi: {
    agent: ["agents", "ralph.agent.md"],
    reference: ["skills", "workflow", "ralph", "REFERENCE.md"],
  },
  claude: {
    agent: ["agents", "ralph.md"],
    reference: ["skills", "ralph", "REFERENCE.md"],
  },
};

/** The name each harness supplies, and the other's name it must not carry.
 * @type {Record<"pi" | "claude", { own: string, other: string }>} */
const MECHANISM = {
  pi: { own: "idle_watch", other: "ScheduleWakeup" },
  claude: { own: "ScheduleWakeup", other: "idle_watch" },
};

/** @type {ReturnType<typeof createTempRoot>} */
const tempRoot = createTempRoot("agent-cortex-ralph-idle-watch-");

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

/** Stage both installs once and read the rendered ralph agent and idle-watch reference.
 * @returns {Promise<{ pi: { root: string, agent: string, reference: string }, claude: { root: string, agent: string, reference: string } }>} */
let staged = null;
function stageBoth() {
  staged ??= (async () => {
    /** @type {Record<string, string>} */
    const rendered = {};
    const output = [];
    for (const harness of /** @type {const} */ (["pi", "claude"])) {
      const out = await tempRoot.createWorkspace();
      const result = await runCli(["install", harness, "--output", out]);
      assert.equal(result.exitCode, 0, `install ${harness} failed: ${result.stdout}${result.stderr}`);
      output.push(result.stdout, result.stderr);
      rendered[harness] = JSON.stringify({
        root: out,
        agent: await readFile(join(out, ...RENDERED[harness].agent), "utf-8"),
        reference: await readFile(join(out, ...RENDERED[harness].reference), "utf-8"),
      });
    }
    const parsed = Object.fromEntries(Object.entries(rendered).map(([h, json]) => [h, JSON.parse(json)]));
    assert.doesNotMatch(
      output.join("\n"),
      /has no (?:claude|pi) mapping/,
      "no shipped text relies on a null-mapped tool token",
    );
    return parsed;
  })();
  return staged;
}

/** One markdown section: from its heading up to the next heading of the same or a
 * shallower depth.
 * @param {string} doc
 * @param {string} heading literal heading text, e.g. "## Idle Watch"
 * @returns {string} */
function section(doc, heading) {
  const start = doc.indexOf(heading);
  assert.notEqual(start, -1, `heading "${heading}" is missing`);
  const depth = /** @type {number} */ (heading.match(/^#+/)?.[0].length);
  const rest = doc.slice(start + heading.length);
  const next = rest.search(new RegExp(`\\n#{1,${depth}} `));
  return next === -1 ? rest : rest.slice(0, next);
}

/** The shared half of the agent's idle-watch section: the policy, which ends where
 * the install includes the harness's own wake section.
 * @param {string} agent
 * @returns {string} */
function sharedAgentPolicy(agent) {
  assert.ok(agent.includes(WAKE_HEADING), `the ${WAKE_HEADING} section is included in the rendered agent`);
  const policy = section(agent, AGENT_HEADING);
  assert.ok(!policy.includes(WAKE_HEADING), "the policy ends where the wake section is included");
  return policy;
}

/** The tool names the harness grants ralph, read from the rendered frontmatter.
 * @param {string} agent
 * @returns {string[]} */
function grantedTools(agent) {
  const line = agent.split("\n").find((l) => l.startsWith("tools:"));
  assert.ok(line, "the rendered agent states its tool set");
  return line
    .slice("tools:".length)
    .trim()
    .replace(/^"|"$/g, "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

describe("ralph's idle watch renders per harness", () => {
  it("renders the idle-watch policy in the reference identically on both harnesses", async () => {
    const { pi, claude } = await stageBoth();

    assert.equal(
      section(pi.reference, REFERENCE_HEADING),
      section(claude.reference, REFERENCE_HEADING),
      "the reference's idle-watch policy is one authored copy",
    );
  });

  it("keeps ralph's own idle-watch policy identical outside the wake section", async () => {
    const { pi, claude } = await stageBoth();

    assert.equal(
      sharedAgentPolicy(pi.agent),
      sharedAgentPolicy(claude.agent),
      "the agent's idle-watch policy is the same text up to the included wake section",
    );
  });

  it("names neither harness's mechanism in the shared idle-watch policy", async () => {
    const { pi, claude } = await stageBoth();

    // The name reaches ralph through its tool set below; a shared section that
    // spells one out is a call shape a harness without that tool cannot follow.
    for (const [harness, doc] of [
      ["pi reference", section(pi.reference, REFERENCE_HEADING)],
      ["claude reference", section(claude.reference, REFERENCE_HEADING)],
      ["pi agent", sharedAgentPolicy(pi.agent)],
      ["claude agent", sharedAgentPolicy(claude.agent)],
    ]) {
      assert.doesNotMatch(doc, /\bidle_watch\b/, `${harness} policy names no idle_watch`);
      assert.doesNotMatch(doc, /\bScheduleWakeup\b/, `${harness} policy names no ScheduleWakeup`);
    }
  });

  it("states the no-watcher fallback in the reference on both harnesses", async () => {
    const { pi, claude } = await stageBoth();

    for (const [harness, doc] of [
      ["pi", pi.reference],
      ["claude", claude.reference],
    ]) {
      // A session with no watch must be told what to do instead, and the
      // fallback must not name a mechanism that is absent there.
      const fallback = section(doc, FALLBACK_HEADING);
      assert.match(fallback, /runs the check once on each prompt/, `${harness} states the fallback`);
    }
  });

  it("grants each harness its own mechanism in ralph's tool set", async () => {
    const { pi, claude } = await stageBoth();

    for (const [harness, agent] of /** @type {const} */ ([
      ["pi", pi.agent],
      ["claude", claude.agent],
    ])) {
      const tools = grantedTools(agent);
      const { own, other } = MECHANISM[harness];
      assert.ok(tools.includes(own), `${harness} grants ralph ${own}`);
      assert.ok(!tools.includes(other), `${harness} does not grant ralph ${other}`);
    }
  });

  it("names each harness's own mechanism in its wake section, and not the other's", async () => {
    const { pi, claude } = await stageBoth();

    for (const [harness, agent] of /** @type {const} */ ([
      ["pi", pi.agent],
      ["claude", claude.agent],
    ])) {
      const wake = section(agent, IDLE_WATCH_HEADING);
      const { own, other } = MECHANISM[harness];
      assert.ok(wake.includes(own), `${harness} wake section names ${own}`);
      assert.ok(!wake.includes(other), `${harness} wake section names no ${other}`);
    }
  });

  it("keeps pi-only details out of the claude wake section and resolves its check path", async () => {
    const { claude } = await stageBoth();
    const wake = section(claude.agent, IDLE_WATCH_HEADING);

    // The env var is the pi extension's, and the grouped source path does not
    // exist in claude's flat skill layout, so neither belongs in this section.
    assert.doesNotMatch(wake, /AGENT_CORTEX_IDLE_WATCH_CHECK/, "the claude wake section names no pi-only env var");
    assert.doesNotMatch(wake, /skills\/workflow\//, "the claude wake section names no grouped source path");

    const row = wake.match(/\$\{CLAUDE_PLUGIN_ROOT\}\/(\S*idle-check\.mjs)/);
    assert.ok(row, "the claude wake section names the check under the plugin root");
    assert.ok((await stat(join(claude.root, row[1]))).isFile(), `the check resolves in the claude layout: ${row[1]}`);
  });
});
