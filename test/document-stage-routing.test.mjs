// The document stage ships twice: create-task's template is read by the stage
// worker, and run-pipeline-stage's playbook is read by a human. When the two
// disagree, a stage applies one layer of the documentation model and drops the
// other, so a change that edits AGENTS.md never runs the audit that exists for
// exactly that drift.
//
// These tests stage both installs and read the rendered files, so they check
// the artefact an arbitrary machine receives rather than this checkout. The
// assertions name the routing, not the prose: which skills the stage sends work
// to, which condition gates each, and whether the template and the playbook
// route to the same set. One test is the deliberate exception — it pins a single
// sentence both files must keep, because dropping that sentence turns a correct
// empty outcome into a demand for a change. Both installs go to workspaces under
// a per-process temp root that a file-level after() hook removes.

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

/** Every skill the document stage routes to. A stage that drops one of them
 * leaves either the human layer or the agent layer unwritten.
 * @type {string[]} */
const DOCUMENTATION_SKILLS = ["style-documentation", "style-comms", "writing-for-agents", "maintain-agent-docs"];

/** The skill whose routing is gated rather than unconditional. */
const GATED_SKILL = "maintain-agent-docs";

/** The condition that makes the gated skill run. Both paths alone do not prove
 * a gate: an unconditional bullet can name them and still run every time. */
const GATE_CONDITION = /when(ever)? the change touch/i;

/** The gate covers either path, never both, so the bullet must join the two with
 * "or". A conjunction there means a change that touches only one of them skips
 * the audit, which is the drift this stage exists to catch. Both patterns allow
 * either order and a short phrase between a path and its join, so a reworded
 * bullet still passes while a conjunction still fails. */
const PATH_UNION = /AGENTS\.md[\s\S]{0,40}?\bor\b[\s\S]{0,40}?docs\/|docs\/[\s\S]{0,40}?\bor\b[\s\S]{0,40}?AGENTS\.md/;
const PATH_CONJUNCTION = /AGENTS\.md`?\s+and\s+`?docs\/|docs\/`?\s+and\s+`?AGENTS\.md/;

/** The files the stage ships: a template for the worker, a playbook for the
 * human. pi keeps the grouped source layout, claude flattens one directory per
 * skill.
 * @type {Record<"pi" | "claude", { label: string, path: string[] }[]>} */
const STAGE_FILES = {
  pi: [
    { label: "template", path: ["skills", "planning", "create-task", "templates", "document.md"] },
    { label: "playbook", path: ["skills", "workflow", "run-pipeline-stage", "playbooks", "document.md"] },
  ],
  claude: [
    { label: "template", path: ["skills", "create-task", "templates", "document.md"] },
    { label: "playbook", path: ["skills", "run-pipeline-stage", "playbooks", "document.md"] },
  ],
};

/** @type {ReturnType<typeof createTempRoot>} */
const tempRoot = createTempRoot("agent-cortex-document-stage-");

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

/** Stage both installs once and read the rendered document-stage files.
 * @returns {Promise<Record<"pi" | "claude", Record<string, string>>>} */
let staged = null;
function stageBoth() {
  staged ??= (async () => {
    /** @type {Record<string, Record<string, string>>} */
    const rendered = {};
    for (const harness of /** @type {const} */ (["pi", "claude"])) {
      const out = await tempRoot.createWorkspace();
      const result = await runCli(["install", harness, "--output", out]);
      assert.equal(result.exitCode, 0, `install ${harness} failed: ${result.stdout}${result.stderr}`);
      rendered[harness] = {};
      for (const file of STAGE_FILES[harness]) {
        rendered[harness][file.label] = await readFile(join(out, ...file.path), "utf-8");
      }
    }
    return /** @type {Record<"pi" | "claude", Record<string, string>>} */ (rendered);
  })();
  return staged;
}

/** A line that opens a bullet. */
const BULLET_START = /^[-*] /;

/** A line that ends a bullet rather than continuing it. */
const NOT_CONTINUATION = /^(#|\d+\.|>|\||`{3})/;

/** Every bullet that routes to a documentation skill, with its wrapped
 * continuation lines joined so the template's flat list and the playbook's
 * nested list compare directly.
 * @param {string} doc
 * @returns {string[]} */
function routingBullets(doc) {
  /** @type {string[]} */
  const bullets = [];
  let open = false;
  for (const raw of doc.split("\n")) {
    const line = raw.trim();
    if (line === "" || NOT_CONTINUATION.test(line)) {
      open = false;
    } else if (BULLET_START.test(line)) {
      bullets.push(line);
      open = true;
    } else if (open) {
      bullets[bullets.length - 1] = `${bullets[bullets.length - 1]} ${line}`;
    }
  }
  return bullets.filter((bullet) => DOCUMENTATION_SKILLS.some((skill) => bullet.includes(skill)));
}

describe("document stage routes to both documentation layers", () => {
  for (const harness of /** @type {const} */ (["pi", "claude"])) {
    it(`${harness}: the template and the playbook route to the same documentation skills`, async () => {
      const { template, playbook } = (await stageBoth())[harness];

      for (const [label, doc] of [["template", template], ["playbook", playbook]]) {
        const routed = routingBullets(doc).join("\n");
        assert.deepEqual(
          DOCUMENTATION_SKILLS.filter((skill) => !routed.includes(skill)),
          [],
          `the ${harness} ${label} does not route to every documentation skill`,
        );
      }

      assert.deepEqual(
        routingBullets(template),
        routingBullets(playbook),
        `the ${harness} template and playbook must route to the same skills with the same gate`,
      );
    });

    it(`${harness}: ${GATED_SKILL} is gated on the change touching AGENTS.md or docs/`, async () => {
      const { template, playbook } = (await stageBoth())[harness];

      for (const [label, doc] of [["template", template], ["playbook", playbook]]) {
        const gated = routingBullets(doc).filter((line) => line.includes(GATED_SKILL));
        assert.equal(gated.length, 1, `the ${harness} ${label} routes to ${GATED_SKILL} on exactly one line`);
        assert.match(gated[0], /AGENTS\.md/, `the ${harness} ${label} names AGENTS.md in the ${GATED_SKILL} bullet`);
        assert.match(gated[0], /docs\//, `the ${harness} ${label} names docs/ in the ${GATED_SKILL} bullet`);
        assert.match(
          gated[0],
          GATE_CONDITION,
          `the ${harness} ${label} makes ${GATED_SKILL} conditional on the change touching those paths`,
        );
        assert.match(
          gated[0],
          PATH_UNION,
          `the ${harness} ${label} runs ${GATED_SKILL} for a change touching AGENTS.md or docs/`,
        );
        assert.doesNotMatch(
          gated[0],
          PATH_CONJUNCTION,
          `the ${harness} ${label} must not require both AGENTS.md and docs/ before running ${GATED_SKILL}`,
        );
      }
    });

    it(`${harness}: an unchanged document stays a correct outcome`, async () => {
      const { template, playbook } = (await stageBoth())[harness];

      for (const [label, doc] of [["template", template], ["playbook", playbook]]) {
        assert.match(doc, /doing nothing is a correct outcome/i, `the ${harness} ${label} keeps the do-nothing outcome`);
      }
    });
  }
});
