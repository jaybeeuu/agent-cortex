// The unscored-state repair is carried by rendered skill text: record-idea scores
// the idea it just created, and hitl-queue and prioritise score every unscored
// bead their report names in the current writable workspace before presenting a
// ranking, leaving read-only-scope rows unscored and naming strategise when the
// strategy is missing or invalid. These tests stage both installs and read the
// rendered skills, so an install that loses either instruction fails here instead
// of silently letting unscored beads accumulate.
// Both stages go to workspaces under a per-process temp root that a file-level
// after() hook removes, and the checkout's own sources are never read as the
// artefact under test — only the staged trees are.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { installPi } from "../bin/installers/pi.mjs";
import { installClaude } from "../bin/installers/claude.mjs";
import { createTempRoot } from "./helpers/temp-root.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

/** @type {ReturnType<typeof createTempRoot>} */
const tempRoot = createTempRoot("agent-cortex-scoring-instruction-");

/** Where each harness materialises the three skills: pi keeps the grouped
 * source layout, claude flattens one directory per skill.
 * @type {Record<"pi" | "claude", Record<"recordIdea" | "hitlQueue" | "prioritise", string[]>>} */
const LAYOUT = {
  pi: {
    recordIdea: ["skills", "planning", "record-idea", "SKILL.md"],
    hitlQueue: ["skills", "workflow", "hitl-queue", "SKILL.md"],
    prioritise: ["skills", "workflow", "prioritise", "SKILL.md"],
  },
  claude: {
    recordIdea: ["skills", "record-idea", "SKILL.md"],
    hitlQueue: ["skills", "hitl-queue", "SKILL.md"],
    prioritise: ["skills", "prioritise", "SKILL.md"],
  },
};

/** Stage both installs once and read their rendered skills.
 * @returns {Promise<Record<"pi" | "claude", Record<"recordIdea" | "hitlQueue" | "prioritise", string>>>} */
let staged = null;
function stageBoth() {
  staged ??= (async () => {
    /** @type {Record<string, Record<string, string>>} */
    const rendered = {};
    for (const harness of /** @type {const} */ (["pi", "claude"])) {
      const out = await tempRoot.createWorkspace();
      if (harness === "pi") {
        const stub = await tempRoot.createWorkspace();
        await writeFile(join(stub, "package.json"), JSON.stringify({ name: "stub", version: "0.0.0" }));
        await installPi({ root: ROOT, output: out, resolvePackage: async () => stub, warn: () => {} });
      } else {
        await installClaude({ root: ROOT, output: out, warn: () => {} });
      }
      /** @type {Record<string, string>} */
      const skills = {};
      for (const [name, segments] of Object.entries(LAYOUT[harness])) {
        skills[name] = await readFile(join(out, ...segments), "utf-8");
      }
      rendered[harness] = skills;
    }
    return /** @type {Record<"pi" | "claude", Record<"recordIdea" | "hitlQueue" | "prioritise", string>>} */ (rendered);
  })();
  return staged;
}

describe("scoring instructions render on both harnesses", () => {
  it("record-idea tells the caller to score the idea in the same turn at the strategy's no-evidence confidence", async () => {
    const rendered = await stageBoth();

    for (const harness of /** @type {const} */ (["pi", "claude"])) {
      const skill = rendered[harness].recordIdea;
      assert.match(skill, /rice\.mjs/, `${harness} record-idea names the scoring script`);
      assert.match(skill, /same turn/i, `${harness} record-idea scores in the same turn`);
      assert.match(skill, /0\.3/, `${harness} record-idea names confidence 0.3`);
      assert.match(skill, /## How to judge confidence/, `${harness} record-idea reads the strategy's confidence ladder`);
      assert.match(skill, /no stated evidence/i, `${harness} record-idea gives the reason for 0.3`);
    }
  });

  it("hitl-queue tells the caller to score every unscored bead the report names in the current writable workspace before presenting", async () => {
    const rendered = await stageBoth();

    for (const harness of /** @type {const} */ (["pi", "claude"])) {
      const skill = rendered[harness].hitlQueue;
      assert.match(
        skill,
        /score every unscored bead the report names in the current writable workspace before presenting/i,
        `${harness} hitl-queue scores the writable workspace's unscored beads before presenting`,
      );
      assert.match(skill, /rice\.mjs/, `${harness} hitl-queue names the scoring script`);
      assert.match(skill, /read-only/i, `${harness} hitl-queue keeps the report script read-only`);
      assert.match(
        skill,
        /Leave unscored rows from read-only scopes unscored/i,
        `${harness} hitl-queue leaves read-only-scope rows unscored`,
      );
      assert.match(
        skill,
        /do not count toward that condition/i,
        `${harness} hitl-queue excludes read-only-scope rows from repeating the pass`,
      );
    }
  });

  it("prioritise tells the caller to score every unscored bead the report names in the current writable workspace before presenting", async () => {
    const rendered = await stageBoth();

    for (const harness of /** @type {const} */ (["pi", "claude"])) {
      const skill = rendered[harness].prioritise;
      assert.match(
        skill,
        /score every unscored bead the report names in the current writable workspace before presenting/i,
        `${harness} prioritise scores the writable workspace's unscored beads before presenting`,
      );
      assert.match(skill, /rice\.mjs/, `${harness} prioritise names the scoring script`);
      assert.match(
        skill,
        /Leave unscored rows from read-only scopes unscored/i,
        `${harness} prioritise leaves read-only-scope rows unscored`,
      );
      assert.match(
        skill,
        /do not count toward that condition/i,
        `${harness} prioritise excludes read-only-scope rows from repeating the pass`,
      );
    }
  });

  it("defines the missing or invalid strategy path in all three skills", async () => {
    const rendered = await stageBoth();

    for (const harness of /** @type {const} */ (["pi", "claude"])) {
      for (const skillName of /** @type {const} */ (["recordIdea", "hitlQueue", "prioritise"])) {
        const skill = rendered[harness][skillName];
        assert.match(skill, /missing or invalid strategy/i, `${harness} ${skillName} names the missing or invalid strategy`);
        assert.match(skill, /exits? 1/i, `${harness} ${skillName} states the refusal exit code`);
        assert.match(skill, /writes nothing/i, `${harness} ${skillName} states the refusal writes nothing`);
        assert.match(skill, /strategise/i, `${harness} ${skillName} names strategise as the fix`);
      }
    }
  });

  it("renders the same scoring instruction on both harnesses apart from the staged script path", async () => {
    const rendered = await stageBoth();
    /** @param {string} doc @param {string} start @param {string} end @returns {string} */
    const passage = (doc, start, end) => {
      const from = doc.indexOf(start);
      const to = doc.indexOf(end, from);
      assert.notEqual(from, -1, `passage starts with "${start}"`);
      assert.notEqual(to, -1, `passage ends with "${end}"`);
      return doc.slice(from, to).replace(/[^\s`]*rice\.mjs/g, "<rice-script>");
    };

    /** @type {Record<"recordIdea" | "hitlQueue" | "prioritise", [string, string]>} */
    const bounds = {
      recordIdea: ["5. **Score the bead in the same turn.**", "6. **Verify the record.**"],
      hitlQueue: ["3. **Score every unscored bead", "4. **Report it as printed**"],
      prioritise: ["Score every unscored bead the report names in the current writable workspace before presenting the ranking:", "Skip a bead whose stored"],
    };

    for (const skill of /** @type {const} */ (["recordIdea", "hitlQueue", "prioritise"])) {
      const [start, end] = bounds[skill];
      assert.equal(
        passage(rendered.pi[skill], start, end),
        passage(rendered.claude[skill], start, end),
        `${skill} carries the same instruction on both harnesses`,
      );
    }
  });
});
