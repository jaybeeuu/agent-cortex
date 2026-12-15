import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { makeFakeBd } from "./helpers/fake-bd.mjs";
import { createTempRoot } from "./helpers/temp-root.mjs";
import { copyPipelineFormula } from "../scripts/lib/pipeline-formula.mjs";

const testDir = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(testDir, "..");
const CREATE_CHORES = join(testDir, "..", "skills", "planning", "create-task", "scripts", "create-chores.mjs");

const tempRoot = createTempRoot("create-chores-");

/** @typedef {import("./helpers/fake-bd.mjs").SeedBead} SeedBead */

/**
 * @typedef {object} FakeBead
 * @property {string} id
 * @property {string} title
 * @property {string[]} labels
 * @property {string | null} parent
 * @property {string} type
 * @property {string} description
 * @property {boolean} validated
 * @property {number} [priority]
 */

/** @typedef {{ issue_id: string, depends_on_id: string, type: string }} FakeDep */

/**
 * @typedef {object} FakeState
 * @property {FakeBead[]} beads
 * @property {FakeDep[]} deps
 * @property {FakeDep[]} depAdds
 * @property {string[]} calls
 * @property {string[]} updates
 * @property {string[]} deleted
 * @property {{id: string, text: string}[]} notes
 * @property {{formula: string, vars: Record<string, string>, rootId: string, idMapping: Record<string, string>}[]} pours
 */

/** @typedef {{ exitCode: number, stdout: string, stderr: string }} RunResult */

/** @typedef {object} FakeBdTools
 * @property {string} dir
 * @property {(args?: string[]) => Promise<RunResult>} run
 * @property {() => Promise<FakeState>} readState
 */

/** A standalone AFK task with no feature parent.
 * @returns {SeedBead} */
function standaloneTask() {
  return { id: "task-1", title: "Standalone task", labels: ["execution:afk"], type: "task" };
}

/** A feature with two AFK implementation tasks and a HITL planning bead.
 * @returns {SeedBead[]} */
function featureWithTasks() {
  return [
    { id: "feature-1", title: "Feature", labels: ["execution:hitl"], type: "feature" },
    { id: "plan-1", title: "Plan: Feature", labels: ["execution:hitl"], parent: "feature-1", type: "task" },
    { id: "task-1", title: "First task", labels: ["execution:afk"], parent: "feature-1", type: "task" },
    { id: "task-2", title: "Second task", labels: ["execution:afk"], parent: "feature-1", type: "task" },
  ];
}

/**
 * @param {string[]} args
 * @param {Record<string, string | undefined>} env
 * @param {string} cwd
 * @returns {Promise<RunResult>}
 */
function runScript(args, env, cwd) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CREATE_CHORES, ...args],
      { env: { ...process.env, ...env }, cwd },
      (error, stdout, stderr) => {
        resolve({ exitCode: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr });
      },
    );
  });
}

/**
 * @param {SeedBead[]} beads
 * @param {(tools: FakeBdTools) => Promise<void>} body
 * @param {{ formula?: boolean }} [options]
 * @returns {Promise<void>}
 */
async function withFakeBd(beads, body, { formula = false } = {}) {
  const dir = await tempRoot.createWorkspace();
  const { bin, state } = await makeFakeBd(dir, { beads });
  if (formula) {
    await mkdir(join(dir, ".beads"), { recursive: true });
    const copy = await copyPipelineFormula({ root: REPO_ROOT, projectDir: dir });
    assert.equal(copy.action, "written", copy.message);
  }

  await body({
    dir,
    run: (args = ["--parent", "task-1"]) =>
      runScript(args, { BD_PATH: bin, FAKE_BD_STATE: state }, dir),
    readState: async () => JSON.parse(await readFile(state, "utf8")),
  });
}

/**
 * @param {FakeBead[]} beads
 * @returns {Record<string, number>}
 */
function countRoles(beads) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const bead of beads) {
    for (const label of bead.labels) {
      if (label.startsWith("stage:") || label.startsWith("lifecycle:")) {
        counts[label] = (counts[label] ?? 0) + 1;
      }
    }
  }
  return counts;
}

/** @param {FakeState} state @param {string} issueId @returns {string[]} */
function blocksOf(state, issueId) {
  return state.deps
    .filter((dep) => dep.issue_id === issueId && dep.type === "blocks")
    .map((dep) => dep.depends_on_id)
    .sort();
}

/** @param {FakeBead[]} beads @param {string} id @returns {FakeBead} */
function beadById(beads, id) {
  const bead = beads.find((candidate) => candidate.id === id);
  assert.ok(bead, `the tree has no bead ${id}`);
  return bead;
}

const NINE_TASK_STAGES = [
  "stage:code",
  "stage:verify",
  "stage:review-behaviour",
  "stage:review-quality",
  "stage:review-tests",
  "stage:review-security",
  "stage:review-coordinator",
  "stage:document",
  "stage:integrate",
];

describe("create-chores for a standalone task", () => {
  it("creates the nine task stages ending at integrate, with no per-task gate, post-merge, or housekeeping", async () => {
    await withFakeBd([standaloneTask()], async ({ run, readState }) => {
      const { exitCode, stdout, stderr } = await run();
      assert.equal(exitCode, 0, stderr);

      const state = await readState();
      const children = state.beads.filter((bead) => bead.parent === "task-1");
      assert.equal(children.length, 9, "one task expands to nine stage chores");
      for (const role of NINE_TASK_STAGES) {
        assert.equal(countRoles(children)[role], 1, `${role} appears exactly once`);
      }
      assert.equal(countRoles(children)["lifecycle:feature-pr"] ?? 0, 0);
      assert.equal(countRoles(children)["lifecycle:post-merge"] ?? 0, 0);
      assert.equal(countRoles(children)["lifecycle:housekeeping"] ?? 0, 0);

      const mapping = JSON.parse(stdout);
      assert.deepEqual(Object.keys(mapping).sort(), [
        "code",
        "document",
        "integrate",
        "review-behaviour",
        "review-coordinator",
        "review-quality",
        "review-security",
        "review-tests",
        "verify",
      ]);
    });
  });

  it("chains document into integrate and gives every stage the parent's execution label and requested priority", async () => {
    await withFakeBd([standaloneTask()], async ({ run, readState }) => {
      const { exitCode, stdout, stderr } = await run(["--parent", "task-1", "--priority", "0"]);
      assert.equal(exitCode, 0, stderr);
      const mapping = JSON.parse(stdout);
      const state = await readState();

      assert.deepEqual(blocksOf(state, mapping.integrate), [mapping.document]);
      assert.deepEqual(blocksOf(state, mapping.document), [mapping["review-coordinator"]]);

      for (const role of NINE_TASK_STAGES) {
        const stageId = role.slice("stage:".length);
        const stage = beadById(state.beads, mapping[stageId]);
        assert.deepEqual([...stage.labels].sort(), ["execution:afk", role], `${stageId} carries the inherited execution label`);
        assert.equal(stage.priority, 0, `${stageId} takes the requested priority`);
      }
    });
  });

  it("creates no bead and wires no dep on a second run", async () => {
    await withFakeBd([standaloneTask()], async ({ run, readState }) => {
      const first = await run();
      assert.equal(first.exitCode, 0, first.stderr);
      const expanded = await readState();

      const second = await run();
      assert.equal(second.exitCode, 0, second.stderr);
      const rerun = await readState();

      assert.deepEqual(JSON.parse(second.stdout), JSON.parse(first.stdout));
      assert.equal(rerun.beads.length, expanded.beads.length);
      assert.deepEqual(rerun.depAdds, expanded.depAdds);
    });
  });
});

describe("create-chores for a feature child task", () => {
  it("creates one feature-level gate and one post-merge and housekeeping chore under the feature", async () => {
    await withFakeBd(featureWithTasks(), async ({ run, readState }) => {
      const { exitCode, stdout, stderr } = await run(["--parent", "task-1"]);
      assert.equal(exitCode, 0, stderr);
      const mapping = JSON.parse(stdout);
      const state = await readState();

      const featureChildren = state.beads.filter((bead) => bead.parent === "feature-1");
      const gate = beadById(state.beads, mapping.featurePrReview);
      const postMerge = beadById(state.beads, mapping["post-merge"]);
      const housekeeping = beadById(state.beads, mapping.housekeeping);

      assert.equal(gate.parent, "feature-1");
      assert.equal(gate.type, "task");
      assert.deepEqual([...gate.labels].sort(), ["execution:hitl", "lifecycle:feature-pr"]);
      assert.equal(gate.validated, true);

      assert.equal(postMerge.parent, "feature-1");
      assert.equal(postMerge.type, "chore");
      assert.deepEqual([...postMerge.labels].sort(), [
        "execution:afk",
        "lifecycle:post-merge",
        "stage:post-merge",
      ]);
      assert.equal(housekeeping.parent, "feature-1");
      assert.deepEqual([...housekeeping.labels].sort(), [
        "execution:afk",
        "lifecycle:housekeeping",
        "stage:housekeeping",
      ]);

      assert.equal(
        featureChildren.filter((bead) => bead.labels.includes("lifecycle:feature-pr")).length,
        1,
        "one feature-level gate under the feature",
      );
      assert.equal(
        featureChildren.filter((bead) => bead.labels.includes("lifecycle:post-merge")).length,
        1,
        "one feature-level post-merge chore under the feature",
      );
      assert.equal(
        featureChildren.filter((bead) => bead.labels.includes("lifecycle:housekeeping")).length,
        1,
        "one feature-level housekeeping chore under the feature",
      );
    });
  });

  it("leaves the task chain without any per-task gate, post-merge, or housekeeping", async () => {
    await withFakeBd(featureWithTasks(), async ({ run, readState }) => {
      const { exitCode, stderr } = await run(["--parent", "task-1"]);
      assert.equal(exitCode, 0, stderr);
      const state = await readState();

      const taskChildren = state.beads.filter((bead) => bead.parent === "task-1");
      assert.equal(taskChildren.length, 9);
      assert.deepEqual(
        taskChildren.flatMap((bead) => bead.labels.filter((label) => label.startsWith("lifecycle:"))),
        [],
        "the implementation task owns no lifecycle gate or settlement chore",
      );
    });
  });

  it("blocks the feature gate on every implementation task under the feature, not the planning bead", async () => {
    await withFakeBd(featureWithTasks(), async ({ run, readState }) => {
      const { exitCode, stdout, stderr } = await run(["--parent", "task-1"]);
      assert.equal(exitCode, 0, stderr);
      const mapping = JSON.parse(stdout);
      const state = await readState();

      assert.deepEqual(blocksOf(state, mapping.featurePrReview), ["task-1", "task-2"]);
      assert.deepEqual(blocksOf(state, mapping["post-merge"]), [mapping.featurePrReview]);
      assert.deepEqual(blocksOf(state, mapping.housekeeping), [mapping.featurePrReview]);
    });
  });

  it("is idempotent across the first task and the second task under the same feature", async () => {
    await withFakeBd(featureWithTasks(), async ({ run, readState }) => {
      const first = await run(["--parent", "task-1"]);
      assert.equal(first.exitCode, 0, first.stderr);
      const firstMapping = JSON.parse(first.stdout);

      const second = await run(["--parent", "task-1"]);
      assert.equal(second.exitCode, 0, second.stderr);
      const afterRepeat = await readState();
      assert.deepEqual(JSON.parse(second.stdout), firstMapping);
      assert.equal(afterRepeat.pours.length, 0);

      const third = await run(["--parent", "task-2"]);
      assert.equal(third.exitCode, 0, third.stderr);
      const thirdMapping = JSON.parse(third.stdout);
      const state = await readState();

      assert.equal(thirdMapping.featurePrReview, firstMapping.featurePrReview);
      assert.equal(thirdMapping["post-merge"], firstMapping["post-merge"]);
      assert.equal(thirdMapping.housekeeping, firstMapping.housekeeping);
      assert.equal(
        state.beads.filter((bead) => bead.labels.includes("lifecycle:feature-pr")).length,
        1,
        "expanding a second task creates no second feature gate",
      );
      assert.equal(
        state.beads.filter((bead) => bead.labels.includes("lifecycle:post-merge")).length,
        1,
      );
      assert.equal(
        state.beads.filter((bead) => bead.labels.includes("lifecycle:housekeeping")).length,
        1,
      );
      assert.deepEqual(blocksOf(state, firstMapping.featurePrReview), ["task-1", "task-2"]);
    });
  });
});

describe("create-chores for a task with a non-feature parent", () => {
  it("creates no feature-level chores under a parent that is not a feature", async () => {
    const beads = [
      { id: "epic-1", title: "Epic", labels: ["execution:hitl"], type: "epic" },
      { id: "task-1", title: "Task", labels: ["execution:afk"], parent: "epic-1", type: "task" },
    ];
    await withFakeBd(beads, async ({ run, readState }) => {
      const { exitCode, stdout, stderr } = await run(["--parent", "task-1"]);
      assert.equal(exitCode, 0, stderr);
      const mapping = JSON.parse(stdout);
      const state = await readState();

      assert.deepEqual(
        Object.keys(mapping).filter((key) => ["featurePrReview", "post-merge", "housekeeping"].includes(key)),
        [],
        "the mapping carries no feature-level role",
      );
      assert.deepEqual(
        state.beads.filter((bead) => bead.parent === "epic-1" && bead.id !== "task-1"),
        [],
        "no gate or settlement chore is created under the non-feature parent",
      );
    });
  });
});

describe("create-chores through the shipped formula", () => {
  it("pours the task stage chain once and creates the feature-level chores under the feature", async () => {
    await withFakeBd(featureWithTasks(), async ({ run, readState }) => {
      const { exitCode, stdout, stderr } = await run(["--parent", "task-1", "--priority", "0"]);
      assert.equal(exitCode, 0, stderr);
      const mapping = JSON.parse(stdout);
      const state = await readState();

      assert.equal(state.pours.length, 1, "one pour per expansion");
      assert.deepEqual(state.deleted, [state.pours[0].rootId]);
      const taskChildren = state.beads.filter((bead) => bead.parent === "task-1");
      assert.equal(taskChildren.length, 9);

      for (const role of NINE_TASK_STAGES) {
        const stageId = role.slice("stage:".length);
        const stage = beadById(state.beads, mapping[stageId]);
        assert.equal(stage.parent, "task-1", `${stageId} is a child of the task`);
        assert.deepEqual([...stage.labels].sort(), ["execution:afk", role], `${stageId} carries the inherited execution label`);
        assert.equal(stage.priority, 0, `${stageId} takes the requested priority`);
      }

      const gate = beadById(state.beads, mapping.featurePrReview);
      assert.equal(gate.parent, "feature-1");
      assert.deepEqual(blocksOf(state, gate.id), ["task-1", "task-2"]);

      const postMerge = beadById(state.beads, mapping["post-merge"]);
      assert.equal(postMerge.parent, "feature-1");
      const housekeeping = beadById(state.beads, mapping.housekeeping);
      assert.equal(housekeeping.parent, "feature-1");

      const second = await run(["--parent", "task-1"]);
      assert.equal(second.exitCode, 0, second.stderr);
      const afterSecond = await readState();
      assert.equal(afterSecond.pours.length, 1, "the second run does not pour again");
      assert.equal(afterSecond.beads.length, state.beads.length, "no bead is duplicated");
      assert.deepEqual(afterSecond.depAdds, state.depAdds, "no dependency is rewired");
    }, { formula: true });
  });

  it("falls back to the per-stage path when the formula is absent", async () => {
    await withFakeBd([standaloneTask()], async ({ run, readState }) => {
      const { exitCode, stderr } = await run();
      assert.equal(exitCode, 0, stderr);
      const state = await readState();
      assert.equal(state.pours.length, 0);
      assert.equal(state.beads.filter((bead) => bead.parent === "task-1").length, 9);
    });
  });
});

describe("feature-level chore descriptions", () => {
  it("stores the post-merge and housekeeping descriptions without running the commands they name", async () => {
    await withFakeBd(featureWithTasks(), async ({ run, readState }) => {
      const { exitCode, stdout, stderr } = await run(["--parent", "task-1"]);
      assert.equal(exitCode, 0, stderr);
      const mapping = JSON.parse(stdout);
      const state = await readState();

      const postMerge = beadById(state.beads, mapping["post-merge"]);
      assert.match(postMerge.description, /post-merge-check\.mjs/);
      assert.doesNotMatch(postMerge.description, /cannot open ralph-scripts/);
      assert.doesNotMatch(postMerge.description, /\t/);

      const housekeeping = beadById(state.beads, mapping.housekeeping);
      assert.match(housekeeping.description, /prune-worktrees\.mjs/);
      assert.doesNotMatch(housekeeping.description, /cannot open ralph-scripts/);
    });
  });
});
