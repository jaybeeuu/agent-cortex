// The implementer binding is resolved at install time from token-map.json:
// {{CAPABILITY:implementer}} names whichever implementer profile the install
// bound, defaulting to ralph on both harnesses. These tests stage both installs
// (default and an alternate profile) and read the staged artefacts, so a binding
// that never reaches the rendered agent/skill or the staged token map fails here.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadTokenMap, translateToolList } from "../scripts/lib/compose-agent.mjs";
import { createTempRoot } from "./helpers/temp-root.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const CLI_PATH = join(ROOT, "bin", "agent-cortex.mjs");

const tempRoot = createTempRoot("agent-cortex-implementer-");

/** Where each harness materialises the files this binding renders into.
 * @type {Record<"pi" | "claude", { agent: string[], skill: string[] }>} */
const PATHS = {
  pi: { agent: ["agents", "guppi.agent.md"], skill: ["skills", "workflow", "plan", "SKILL.md"] },
  claude: { agent: ["agents", "guppi.md"], skill: ["skills", "plan", "SKILL.md"] },
};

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

/** True when a path exists.
 * @param {string} p
 * @returns {Promise<boolean>} */
async function pathExists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

/** Read the implementer profile an install recorded in its staged token map.
 * @param {string} out
 * @returns {Promise<string | undefined>} */
async function stagedImplementer(out) {
  const map = JSON.parse(await readFile(join(out, "token-map.json"), "utf-8"));
  return map.capabilities?.implementer?.claude?.name ?? map.capabilities?.implementer?.pi?.name;
}

/** Stage one harness install with the given extra CLI arguments.
 * @param {"pi" | "claude"} harness
 * @param {string[]} [extraArgs]
 * @returns {Promise<{ out: string, result: { exitCode: number, stdout: string, stderr: string } }>} */
async function stage(harness, extraArgs = []) {
  const out = await tempRoot.createWorkspace();
  const result = await runCli(["install", harness, "--output", out, ...extraArgs]);
  return { out, result };
}

describe("token-map.json implementer binding", () => {
  it("defaults the implementer capability to ralph on both harnesses", async () => {
    const tokenMap = await loadTokenMap(ROOT);

    assert.deepEqual(tokenMap.capabilities.implementer, {
      claude: { name: "ralph", type: "agent" },
      pi: { name: "ralph", type: "agent" },
    });
    assert.equal(tokenMap.implementers?.default, "ralph");
    assert.deepEqual(Object.keys(tokenMap.implementers?.profiles ?? {}).sort(), ["gc", "ralph"]);
  });

  it("refuses the implementer capability in a tool list", async () => {
    const tokenMap = await loadTokenMap(ROOT);

    assert.throws(
      () => translateToolList(["implementer"], tokenMap, "claude"),
      /capability "implementer" is a claude agent \(ralph\) and cannot appear in a tool list/,
    );
  });
});

describe("install implementer binding", () => {
  it("records and renders the default ralph binding on both harnesses", async () => {
    for (const harness of /** @type {const} */ (["pi", "claude"])) {
      const { out, result } = await stage(harness);
      assert.equal(result.exitCode, 0, `install ${harness} failed: ${result.stdout}${result.stderr}`);

      assert.equal(await stagedImplementer(out), "ralph", `${harness} records the default binding`);

      const agent = await readFile(join(out, ...PATHS[harness].agent), "utf-8");
      const skill = await readFile(join(out, ...PATHS[harness].skill), "utf-8");
      assert.match(agent, /HITL counterpart to ralph:/, `${harness} guppi names the default implementer`);
      assert.match(skill, /Prepare handoff to ralph/, `${harness} plan names the default implementer`);
      for (const [label, doc] of [["agent", agent], ["skill", skill]]) {
        assert.doesNotMatch(doc, /\{\{CAPABILITY:implementer\}\}/, `${harness} ${label} leaves no literal token`);
      }
    }
  });

  it("binds an alternate profile, renders it everywhere, and records it", async () => {
    for (const harness of /** @type {const} */ (["pi", "claude"])) {
      const { out, result } = await stage(harness, ["--implementer", "gc"]);
      assert.equal(result.exitCode, 0, `install ${harness} failed: ${result.stdout}${result.stderr}`);

      assert.equal(await stagedImplementer(out), "gc", `${harness} records the bound profile`);
      const map = JSON.parse(await readFile(join(out, "token-map.json"), "utf-8"));
      assert.equal(map.capabilities.implementer.claude.name, "gc");
      assert.equal(map.capabilities.implementer.pi.name, "gc");

      const agent = await readFile(join(out, ...PATHS[harness].agent), "utf-8");
      const skill = await readFile(join(out, ...PATHS[harness].skill), "utf-8");
      assert.match(agent, /HITL counterpart to gc:/, `${harness} guppi renders the bound profile`);
      assert.match(skill, /Prepare handoff to gc/, `${harness} plan renders the bound profile`);
      assert.match(skill, /workflow:gc/, `${harness} plan renders the bound discovery tag`);
      assert.doesNotMatch(agent, /\bralph\b/, `${harness} guppi keeps no ralph-specific prose`);
      assert.doesNotMatch(skill, /\bralph\b/, `${harness} plan keeps no ralph-specific prose`);
    }
  });

  it("refuses an unknown implementer profile before staging anything", async () => {
    for (const harness of /** @type {const} */ (["pi", "claude"])) {
      const { out, result } = await stage(harness, ["--implementer", "unknown-implementer"]);
      assert.notEqual(result.exitCode, 0, `${harness} refuses the unknown profile`);
      assert.match(result.stderr, /unknown implementer profile "unknown-implementer"/);
      assert.match(result.stderr, /gc/);
      assert.match(result.stderr, /ralph/);
      assert.equal(await pathExists(join(out, "token-map.json")), false, `${harness} writes no staged map`);
    }
  });

  it("keeps the recorded binding when an install is refreshed without the flag", async () => {
    for (const harness of /** @type {const} */ (["pi", "claude"])) {
      const { out, result } = await stage(harness, ["--implementer", "gc"]);
      assert.equal(result.exitCode, 0, `install ${harness} failed: ${result.stdout}${result.stderr}`);

      const rerun = await runCli(["install", harness, "--output", out]);
      assert.equal(rerun.exitCode, 0, `re-install ${harness} failed: ${rerun.stdout}${rerun.stderr}`);
      assert.equal(await stagedImplementer(out), "gc", `${harness} keeps the recorded binding`);
    }
  });
});
