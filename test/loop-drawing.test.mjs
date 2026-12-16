// Guards the loop drawing against the pipeline it claims to draw. The fine map
// in docs/workflows/loop.md names every stage of one implementation task's run,
// and that set is a contract: create-chores.mjs builds the chore tree from
// skills/planning/create-task/pipeline.json, and run-pipeline-stage reads the
// stage label to choose a playbook. A stage added, renamed or removed must move
// the drawing in the same change, or a reader plans work against a pipeline that
// no longer exists.
//
// This drawing ships nowhere — docs/workflows/loop.md is a design artefact of
// this repository — so the subject under test is the checkout's own document.
// Every fine block with a stage index is checked, not the first one: a design
// bead adds its own target map beside the map it changes, and either can rot on
// its own.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
/** The drawing, relative to the repository root. */
const DRAWING = join(ROOT, "docs", "workflows", "loop.md");
/** The stage contract the fine map must agree with. */
const PIPELINE = join(ROOT, "skills", "planning", "create-task", "pipeline.json");
/** A stage-index line, and the `gate:` line that closes it. */
const STAGE_INDEX = /^ stages:([\s\S]*?)\n +gate:/gm;
/** Boxes a fine map draws that are not pipeline stages: the remediation chore
 * every rejecting lens builds, and the human merge gate. */
const NON_STAGE_BOXES = ["Fix", "Merge and close the gate"];

/** Every fenced block in a document, as its own array of lines.
 * @param {string} text
 * @returns {string[][]} */
function fencedBlocks(text) {
  /** @type {string[][]} */
  const blocks = [];
  /** @type {string[] | null} */
  let current = null;
  for (const line of text.split("\n")) {
    if (line.trim().startsWith("```")) {
      if (current === null) {
        current = [];
      } else {
        blocks.push(current);
        current = null;
      }
      continue;
    }
    if (current !== null) current.push(line);
  }
  return blocks;
}

/** The stage ids a fine-map stage index names, in the order it names them.
 * @param {string[]} block
 * @returns {string[]} */
function stageIndex(block) {
  const match = /^ stages:([\s\S]*?)\n +gate:/m.exec(block.join("\n"));
  if (match === null) return [];
  return match[1]
    .split(/[\s,]+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

/** The box labels a fine map draws.
 * @param {string[]} block
 * @returns {string[]} */
function boxLabels(block) {
  return [...block.join("\n").matchAll(/\[([^\]]+)\]/g)].map((match) => match[1]);
}

const drawing = await readFile(DRAWING, "utf8");
const pipeline = JSON.parse(await readFile(PIPELINE, "utf8"));
/** @type {string[]} */
const stageIds = pipeline.stages.map((/** @type {{ id: string }} */ stage) => stage.id);
/** @type {string[]} */
const stageTitles = pipeline.stages.map((/** @type {{ title: string }} */ stage) => stage.title);
/** Feature-level stage titles may be drawn beside the task fine map. @type {string[]} */
const featureStageTitles = pipeline.featureStages.map((/** @type {{ title: string }} */ stage) => stage.title);
/** The fenced blocks that carry a stage index, one per fine map. */
const fineBlocks = fencedBlocks(drawing).filter((block) => stageIndex(block).length > 0);

describe("the loop drawing's fine map", () => {
  it("carries at least one fine map", () => {
    assert.ok(fineBlocks.length >= 1, "expected a fine block carrying a stage index");
  });

  for (const [index, block] of fineBlocks.entries()) {
    it(`fine map ${index + 1} names every stage in pipeline.json, in its order`, () => {
      assert.deepEqual(stageIndex(block), stageIds);
    });

    it(`fine map ${index + 1} draws every stage as its own box`, () => {
      const labels = boxLabels(block);
      const missing = stageTitles.filter((title) => !labels.includes(title));
      assert.deepEqual(missing, [], `stages with no box drawn: ${missing.join(", ")}`);
    });

    it(`fine map ${index + 1} draws no box the pipeline does not have`, () => {
      const labels = boxLabels(block);
      const known = [...stageTitles, ...featureStageTitles, ...NON_STAGE_BOXES];
      const unknown = labels.filter((label) => !known.includes(label));
      assert.deepEqual(unknown, [], `boxes that name no stage or allowed box: ${unknown.join(", ")}`);
    });
  }

  it("draws the human merge gate", () => {
    for (const block of fineBlocks) {
      assert.match(block.join("\n"), /\[Merge and close the gate\] \(human\)/);
    }
  });
});
