import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { makeFakeBd } from "./helpers/fake-bd.mjs";
import { createTempRoot } from "./helpers/temp-root.mjs";
import { copyPipelineFormula } from "../scripts/lib/pipeline-formula.mjs";

const testDir = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(testDir, "..");
const CREATE_CHORES = join(testDir, "..", "skills", "planning", "create-task", "scripts", "create-chores.mjs");

// One temp root per file, removed by the file-level `after()` hook it registers.
const tempRoot = createTempRoot("create-chores-");

/**
 * A bead the fake `bd` holds, with every flag the fake records.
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

/**
 * A `blocks` dependency the fake recorded.
 * @typedef {object} FakeDep
 * @property {string} issue_id
 * @property {string} depends_on_id
 * @property {string} type
 */

/**
 * The fake `bd`'s state file.
 * @typedef {object} FakeState
 * @property {FakeBead[]} beads
 * @property {FakeDep[]} deps
 * @property {FakeDep[]} depAdds  Every `dep add` call, in order
 * @property {string[]} calls     Every invocation's argv, in order
 * @property {string[]} updates   Every `bd update` invocation, in order
 * @property {string[]} deleted   Every deleted bead id, in order
 * @property {{id: string, text: string}[]} notes  Every `bd note` call, in order
 * @property {{formula: string, vars: Record<string, string>, rootId: string, idMapping: Record<string, string>}[]} pours
 * @property {import("./helpers/fake-bd.mjs").FakeFailure[]} failures  Calls the fake was told to refuse
 * @property {Record<string, number>} failuresSeen  How often each command was called
 */

/**
 * A bead seeded into the fake before the script runs.
 * @typedef {object} SeedBead
 * @property {string} id
 * @property {string} title
 * @property {string[]} labels
 * @property {string | null} [parent]
 * @property {string[]} [dependsOn]
 */

/**
 * The outcome of one script run.
 * @typedef {object} RunResult
 * @property {number} exitCode
 * @property {string} stdout
 * @property {string} stderr
 */

/**
 * A fake `bd` bound to a temp directory, plus the readers a test needs.
 * @typedef {object} FakeBdTools
 * @property {string} dir  The workspace the script runs in, and where a formula is looked for
 * @property {(args?: string[]) => Promise<RunResult>} run
 * @property {() => Promise<FakeState>} readState
 */

/** The `execution:afk` parent bead the script expands.
 * @returns {SeedBead} */
function parentBead() {
  return { id: "parent-1", title: "Feature", labels: ["execution:afk"] };
}

/** A stage chore the fake already holds — what a partially completed expansion leaves.
 * @param {string} id @param {string} stage @param {string[]} [dependsOn]
 * @returns {SeedBead} */
function stageChore(id, stage, dependsOn = []) {
  return {
    id,
    title: `[parent-1] ${stage}`,
    labels: ["execution:afk", `stage:${stage}`],
    parent: "parent-1",
    dependsOn,
  };
}

/** Run one script invocation with the given env overrides, in `cwd`.
 * @param {string[]} args
 * @param {Record<string, string | undefined>} env
 * @param {string} cwd
 * @returns {Promise<RunResult>} */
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

/** Run `body` against a fresh fake `bd` seeded with `beads`.
 *
 * The script runs inside that workspace, so `.beads/` discovery — and therefore
 * whether the shipped formula is found — is decided by the test, never by the
 * checkout the suite happens to run in. With `formula`, the real formula is
 * installed the way `agent-cortex install` installs it, which also proves the
 * installer's copy and the script's lookup agree on id and filename.
 * @param {SeedBead[]} beads
 * @param {(tools: FakeBdTools) => Promise<void>} body
 * @param {{ formula?: boolean, failures?: import("./helpers/fake-bd.mjs").FakeFailure[] }} [options]
 *        `failures` names the `bd` calls this run must refuse, so a test can drive a
 *        failure after any step
 * @returns {Promise<void>} */
async function withFakeBd(beads, body, { formula = false, failures = [] } = {}) {
  const dir = await tempRoot.createWorkspace();
  const { bin, state } = await makeFakeBd(dir, { beads, failures });
  if (formula) {
    // A bd-initialised project: the installer writes into an existing `.beads/`, and
    // creates its `formulas/` child.
    await mkdir(join(dir, ".beads"), { recursive: true });
    const copy = await copyPipelineFormula({ root: REPO_ROOT, projectDir: dir });
    assert.equal(copy.action, "written", copy.message);
  }

  await body({
    dir,
    run: (args = ["--parent", "parent-1"]) =>
      runScript(args, { BD_PATH: bin, FAKE_BD_STATE: state }, dir),
    readState: async () => JSON.parse(await readFile(state, "utf8")),
  });
}

/** Run create-chores.mjs against a fake `bd` with a parent that already
 * carries `parentLabels` — the labels `bd create --parent` inherits.
 * @param {string[]} parentLabels  Labels seeded on the parent bead
 * @returns {Promise<{ ids: Record<string, string>, beads: FakeBead[], deps: FakeDep[] }>} */
async function createChoresAgainstFakeBd(parentLabels) {
  /** @type {{ ids: Record<string, string>, beads: FakeBead[], deps: FakeDep[] }} */
  let outcome = { ids: {}, beads: [], deps: [] };

  await withFakeBd([{ ...parentBead(), labels: parentLabels }], async ({ run, readState }) => {
    const { exitCode, stdout, stderr } = await run();
    assert.equal(exitCode, 0, stderr);
    const state = await readState();
    outcome = { ids: JSON.parse(stdout), beads: state.beads, deps: state.deps };
  });

  return outcome;
}

/** How many children carry each pipeline role label.
 * @param {FakeBead[]} beads @returns {Record<string, number>} */
function countRoles(beads) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const bead of beads) {
    for (const label of bead.labels) {
      if (label === "lifecycle:feature-pr" || label.startsWith("stage:")) {
        counts[label] = (counts[label] ?? 0) + 1;
      }
    }
  }
  return counts;
}

/** The eleven roles one expansion must produce, each exactly once. */
/** @type {Record<string, number>} */
const ELEVEN_ROLES = {
  "stage:code": 1,
  "stage:verify": 1,
  "stage:review-behaviour": 1,
  "stage:review-quality": 1,
  "stage:review-tests": 1,
  "stage:review-security": 1,
  "stage:review-coordinator": 1,
  "stage:document": 1,
  "stage:post-merge": 1,
  "stage:housekeeping": 1,
  "lifecycle:feature-pr": 1,
};

describe("create-chores", () => {
  it("gives the PR gate exactly its declared labels, without the parent's inherited execution:afk", async () => {
    const { ids, beads } = await createChoresAgainstFakeBd(["execution:afk"]);

    const gate = beads.find((candidate) => candidate.id === ids.featurePrReview);
    assert.ok(gate, `the run created no bead with id ${ids.featurePrReview}`);
    assert.deepEqual(
      [...gate.labels].sort(),
      ["execution:hitl", "lifecycle:feature-pr"],
    );
  });

  it("still lets stage chores inherit execution:afk from the parent", async () => {
    const { ids, beads } = await createChoresAgainstFakeBd(["execution:afk"]);

    const codeChore = beads.find((candidate) => candidate.id === ids.code);
    assert.ok(codeChore, `the run created no bead with id ${ids.code}`);
    assert.deepEqual(
      [...codeChore.labels].sort(),
      ["execution:afk", "stage:code"],
    );
  });

  it("carries the housekeeping label alongside its stage label", async () => {
    const { ids, beads } = await createChoresAgainstFakeBd(["execution:afk"]);

    const housekeeping = beads.find((candidate) => candidate.id === ids.housekeeping);
    assert.ok(housekeeping, `the run created no bead with id ${ids.housekeeping}`);
    assert.deepEqual(
      [...housekeeping.labels].sort(),
      ["execution:afk", "lifecycle:housekeeping", "stage:housekeeping"],
    );
  });

  it("blocks the housekeeping chore behind the PR gate bead, not behind a stage", async () => {
    const { ids, deps } = await createChoresAgainstFakeBd(["execution:afk"]);

    const housekeepingDeps = deps
      .filter((dep) => dep.issue_id === ids.housekeeping)
      .map((dep) => [dep.depends_on_id, dep.type]);
    assert.deepEqual(housekeepingDeps, [[ids.featurePrReview, "blocks"]]);
  });

  it("stores the post-merge description without running the command it names", async () => {
    const { ids, beads } = await createChoresAgainstFakeBd(["execution:afk"]);

    const postMerge = beads.find((candidate) => candidate.id === ids["post-merge"]);
    assert.ok(postMerge, `the run created no bead with id ${ids["post-merge"]}`);
    assert.match(postMerge.description, /post-merge-check\.mjs/);
    // A shell parsing the description substitutes the backticks: the script name
    // vanishes, `gh run list` runs for real, and its output lands in the description.
    assert.doesNotMatch(postMerge.description, /cannot open ralph-scripts/);
    assert.doesNotMatch(postMerge.description, /\t/);
  });

  it("stores the housekeeping description without running the command it names", async () => {
    const { ids, beads } = await createChoresAgainstFakeBd(["execution:afk"]);

    const housekeeping = beads.find((candidate) => candidate.id === ids.housekeeping);
    assert.ok(housekeeping, `the run created no bead with id ${ids.housekeeping}`);
    assert.match(housekeeping.description, /prune-worktrees\.mjs/);
    assert.doesNotMatch(housekeeping.description, /cannot open ralph-scripts/);
  });

  it("validates the PR gate task but not the stage chores", async () => {
    const { ids, beads } = await createChoresAgainstFakeBd(["execution:afk"]);

    const gate = beads.find((candidate) => candidate.id === ids.featurePrReview);
    assert.ok(gate, `the run created no bead with id ${ids.featurePrReview}`);
    assert.equal(gate.type, "task");
    assert.equal(gate.validated, true);
    assert.match(gate.description, /## Acceptance Criteria/);

    const codeChore = beads.find((candidate) => candidate.id === ids.code);
    assert.ok(codeChore, `the run created no bead with id ${ids.code}`);
    assert.equal(codeChore.validated, false);
  });
});

describe("create-chores on an already expanded parent", () => {
  it("creates no bead, wires no dep, and reports the same mapping as the first run", async () => {
    await withFakeBd([parentBead()], async ({ run, readState }) => {
      const first = await run();
      assert.equal(first.exitCode, 0, first.stderr);
      const firstMapping = JSON.parse(first.stdout);
      const expanded = await readState();

      const second = await run();
      assert.equal(second.exitCode, 0, second.stderr);

      assert.deepEqual(JSON.parse(second.stdout), firstMapping);

      const rerun = await readState();
      assert.equal(rerun.beads.length, expanded.beads.length);
      assert.deepEqual(rerun.depAdds, expanded.depAdds);
    });
  });

  it("leaves exactly one chore per stage and exactly one PR gate", async () => {
    await withFakeBd([parentBead()], async ({ run, readState }) => {
      assert.equal((await run()).exitCode, 0);
      assert.equal((await run()).exitCode, 0);

      assert.deepEqual(countRoles((await readState()).beads), ELEVEN_ROLES);
    });
  });

  it("adds the post-merge and housekeeping chores to a chain expanded before either stage existed", async () => {
    const seeded = [
      parentBead(),
      stageChore("bd-1", "code"),
      stageChore("bd-2", "verify", ["bd-1"]),
      stageChore("bd-3", "review-behaviour", ["bd-2"]),
      stageChore("bd-4", "review-quality", ["bd-2"]),
      stageChore("bd-5", "review-tests", ["bd-2"]),
      stageChore("bd-6", "review-security", ["bd-2"]),
      stageChore("bd-7", "review-coordinator", ["bd-3", "bd-4", "bd-5", "bd-6"]),
      stageChore("bd-8", "document", ["bd-7"]),
      {
        id: "bd-9",
        title: "[parent-1] PR Review and Merge",
        labels: ["execution:hitl", "lifecycle:feature-pr"],
        parent: "parent-1",
        dependsOn: ["bd-8"],
      },
    ];

    await withFakeBd(seeded, async ({ run, readState }) => {
      const { exitCode, stdout, stderr } = await run();
      assert.equal(exitCode, 0, stderr);

      const mapping = JSON.parse(stdout);
      assert.equal(mapping.featurePrReview, "bd-9");

      const created = (await readState()).beads.slice(seeded.length);
      assert.deepEqual(
        created.map((bead) => [...bead.labels].sort()),
        [
          ["execution:afk", "lifecycle:post-merge", "stage:post-merge"],
          ["execution:afk", "lifecycle:housekeeping", "stage:housekeeping"],
        ],
      );

      const state = await readState();
      for (const bead of created) {
        assert.deepEqual(
          state.deps
            .filter((dep) => dep.issue_id === bead.id)
            .map((dep) => dep.depends_on_id),
          ["bd-9"],
          `${bead.id} does not wait on the PR gate`,
        );
      }
    });
  });

  it("does not adopt a stage chore that belongs to another parent", async () => {
    const foreignChore = {
      id: "bd-1",
      title: "[other-1] Code",
      labels: ["execution:afk", "stage:code"],
      parent: "other-1",
    };

    await withFakeBd([parentBead(), foreignChore], async ({ run }) => {
      const { exitCode, stdout, stderr } = await run();
      assert.equal(exitCode, 0, stderr);

      assert.notEqual(JSON.parse(stdout).code, "bd-1");
    });
  });
});

describe("create-chores after a mid-chain failure", () => {
  /** The tree a failure after `verify` leaves behind: code and verify exist, the
   * rest of the chain and the PR gate do not.
   * @returns {SeedBead[]} */
  function failedChain() {
    return [
      parentBead(),
      stageChore("bd-1", "code"),
      stageChore("bd-2", "verify", ["bd-1"]),
    ];
  }

  it("creates only the beads the failed run left out", async () => {
    const seeded = failedChain();

    await withFakeBd(seeded, async ({ run, readState }) => {
      const { exitCode, stderr } = await run();
      assert.equal(exitCode, 0, stderr);

      const created = (await readState()).beads.slice(seeded.length);
      assert.deepEqual(
        created.map((bead) => [...bead.labels].sort()),
        [
          ["execution:afk", "stage:review-behaviour"],
          ["execution:afk", "stage:review-quality"],
          ["execution:afk", "stage:review-tests"],
          ["execution:afk", "stage:review-security"],
          ["execution:afk", "stage:review-coordinator"],
          ["execution:afk", "stage:document"],
          ["execution:afk", "lifecycle:post-merge", "stage:post-merge"],
          ["execution:afk", "lifecycle:housekeeping", "stage:housekeeping"],
          ["execution:hitl", "lifecycle:feature-pr"],
        ],
      );
    });
  });

  it("wires only the dependencies the failed run left out", async () => {
    await withFakeBd(failedChain(), async ({ run, readState }) => {
      const { exitCode, stdout, stderr } = await run();
      assert.equal(exitCode, 0, stderr);

      const mapping = JSON.parse(stdout);
      assert.equal(mapping.code, "bd-1");
      assert.equal(mapping.verify, "bd-2");

      assert.deepEqual((await readState()).depAdds, [
        { issue_id: mapping["review-behaviour"], depends_on_id: "bd-2" },
        { issue_id: mapping["review-quality"], depends_on_id: "bd-2" },
        { issue_id: mapping["review-tests"], depends_on_id: "bd-2" },
        { issue_id: mapping["review-security"], depends_on_id: "bd-2" },
        { issue_id: mapping["review-coordinator"], depends_on_id: mapping["review-behaviour"] },
        { issue_id: mapping["review-coordinator"], depends_on_id: mapping["review-quality"] },
        { issue_id: mapping["review-coordinator"], depends_on_id: mapping["review-tests"] },
        { issue_id: mapping["review-coordinator"], depends_on_id: mapping["review-security"] },
        { issue_id: mapping.document, depends_on_id: mapping["review-coordinator"] },
        { issue_id: mapping.featurePrReview, depends_on_id: mapping.document },
        { issue_id: mapping["post-merge"], depends_on_id: mapping.featurePrReview },
        { issue_id: mapping.housekeeping, depends_on_id: mapping.featurePrReview },
      ]);
    });
  });
});

// ─── The shipped formula ─────────────────────────────────────────────────────

/** The role label a bead carries — `stage:<id>` or `lifecycle:feature-pr`.
 * @param {FakeBead} bead @returns {string | undefined} */
function roleOf(bead) {
  return bead.labels.find((label) => label.startsWith("stage:") || label === "lifecycle:feature-pr");
}

/** Every `blocks` dependency of a bead, described by the role the target plays —
 * so the same tree compares equal whichever path produced it.
 * @param {FakeState} state @param {FakeBead} bead @returns {string[]} */
function blockedRoles(state, bead) {
  return state.deps
    .filter((dep) => dep.issue_id === bead.id && dep.type === "blocks")
    .map((dep) => roleOf(state.beads.find((candidate) => candidate.id === dep.depends_on_id) ?? { id: dep.depends_on_id, title: "", labels: [], parent: null, type: "", description: "", validated: false }) ?? dep.depends_on_id)
    .sort();
}

/** Expand one fresh parent and describe every chore the expansion produced: title,
 * description, labels and blocking edges, keyed by role.
 * @param {{ formula?: boolean }} options
 * @returns {Promise<Record<string, { title: string, description: string, labels: string[], blocks: string[] }>>} */
async function expansionSnapshot(options) {
  /** @type {Record<string, { title: string, description: string, labels: string[], blocks: string[] }>} */
  let snapshot = {};

  await withFakeBd([parentBead()], async ({ run, readState }) => {
    const { exitCode, stderr } = await run();
    assert.equal(exitCode, 0, stderr);
    const state = await readState();

    for (const bead of state.beads.filter((candidate) => candidate.parent === "parent-1")) {
      const role = roleOf(bead);
      assert.ok(role, `child ${bead.id} carries no role label`);
      snapshot[role] = {
        title: bead.title,
        description: bead.description,
        labels: [...bead.labels].sort(),
        blocks: blockedRoles(state, bead),
      };
    }
  }, options);

  return snapshot;
}

describe("create-chores through the shipped formula", () => {
  it("pours once, reparents every step onto the parent, and deletes the molecule root", async () => {
    await withFakeBd([parentBead()], async ({ run, readState }) => {
      const { exitCode, stdout, stderr } = await run();
      assert.equal(exitCode, 0, stderr);
      const mapping = JSON.parse(stdout);
      const state = await readState();

      assert.equal(state.pours.length, 1, "one pour per expansion");
      assert.equal(state.pours[0].formula, "pipeline");

      assert.deepEqual(state.deleted, [state.pours[0].rootId], "the molecule root is deleted");
      assert.ok(
        !state.beads.some((bead) => bead.type === "molecule"),
        "no molecule root is left addressable",
      );

      // One reparent per stage, and the PR gate stays where it always was.
      const reparents = state.updates.filter((update) => update.includes("--parent parent-1"));
      assert.equal(reparents.length, Object.keys(mapping).length - 1);
      for (const id of Object.values(mapping)) {
        const bead = state.beads.find((candidate) => candidate.id === id);
        assert.ok(bead, `${id} is not in the tree`);
        assert.equal(bead.parent, "parent-1", `${id} was not reparented onto the feature bead`);
      }

      // The budget the script's header states: no per-stage create survives.
      assert.deepEqual(
        state.calls.filter((call) => call.startsWith("create ")).length,
        1,
        "the PR gate is the only bd create",
      );
      assert.equal(state.calls.filter((call) => call.startsWith("dep add")).length, 3);
    }, { formula: true });
  });

  it("records the poured formula on the feature bead", async () => {
    await withFakeBd([parentBead()], async ({ run, readState }) => {
      assert.equal((await run()).exitCode, 0);
      const state = await readState();

      assert.equal(state.notes.length, 1, "exactly one note, on a first pour");
      assert.equal(state.notes[0].id, "parent-1");
      assert.match(state.notes[0].text, /poured formula 'pipeline'/);
      assert.match(state.notes[0].text, /code=bd-/);
      assert.match(state.notes[0].text, /molecule root bd-.* deleted/);
    }, { formula: true });
  });

  it("gives every step the parent's labels and the requested priority", async () => {
    await withFakeBd([parentBead()], async ({ run, readState }) => {
      const { exitCode, stdout, stderr } = await run(["--parent", "parent-1", "--priority", "0"]);
      assert.equal(exitCode, 0, stderr);
      const mapping = JSON.parse(stdout);
      const state = await readState();

      // Every poured step, never a sample: one reparent that withholds the inherited
      // label leaves a chore ralph cannot route, and the sample would not say so.
      /** @type {Record<string, string[]>} */
      const expectedLabels = {
        code: ["execution:afk", "stage:code"],
        verify: ["execution:afk", "stage:verify"],
        "review-behaviour": ["execution:afk", "stage:review-behaviour"],
        "review-quality": ["execution:afk", "stage:review-quality"],
        "review-tests": ["execution:afk", "stage:review-tests"],
        "review-security": ["execution:afk", "stage:review-security"],
        "review-coordinator": ["execution:afk", "stage:review-coordinator"],
        document: ["execution:afk", "stage:document"],
        "post-merge": ["execution:afk", "lifecycle:post-merge", "stage:post-merge"],
        housekeeping: ["execution:afk", "lifecycle:housekeeping", "stage:housekeeping"],
      };

      for (const [stage, labels] of Object.entries(expectedLabels)) {
        const step = state.beads.find((bead) => bead.id === mapping[stage]);
        assert.ok(step, `the poured ${stage} chore is in the tree`);
        assert.deepEqual([...step.labels].sort(), labels, `${stage} does not carry its role and inherited labels`);
        assert.equal(step.priority, 0, `${stage} did not take the requested priority`);
      }
    }, { formula: true });
  });

  it("says which path ran, once, on stderr", async () => {
    await withFakeBd([parentBead()], async ({ run }) => {
      const { stderr } = await run();
      const lines = stderr.split("\n").filter((line) => line.startsWith("create-chores:"));
      assert.equal(lines.length, 1, stderr);
      assert.match(lines[0], /poured formula 'pipeline'/);
    }, { formula: true });
  });

  it("creates the same tree as the per-stage path", async () => {
    const poured = await expansionSnapshot({ formula: true });
    const looped = await expansionSnapshot({ formula: false });

    assert.deepEqual(poured, looped);
    // The post-merge description holds a real command in backticks; a pour that
    // ran it would have substituted its output for the text.
    assert.match(poured["stage:post-merge"].description, /`node <ralph-scripts>\/post-merge-check\.mjs`/);
  });

  it("expanding twice ends with exactly one chore per stage and one PR gate", async () => {
    await withFakeBd([parentBead()], async ({ run, readState }) => {
      const first = await run();
      assert.equal(first.exitCode, 0, first.stderr);
      const afterFirst = await readState();

      const second = await run();
      assert.equal(second.exitCode, 0, second.stderr);
      const afterSecond = await readState();

      assert.deepEqual(countRoles(afterSecond.beads), ELEVEN_ROLES);

      assert.equal(afterSecond.pours.length, 1, "the second run does not pour again");
      assert.equal(afterSecond.notes.length, 1, "the pour record is not appended twice");
      assert.deepEqual(JSON.parse(second.stdout), JSON.parse(first.stdout));
      assert.equal(afterSecond.beads.length, afterFirst.beads.length, "no bead is duplicated");
      assert.deepEqual(afterSecond.depAdds, afterFirst.depAdds, "no dependency is rewired");

      const lines = second.stderr.split("\n").filter((line) => line.startsWith("create-chores:"));
      assert.equal(lines.length, 1, second.stderr);
      assert.match(lines[0], /per-stage path — the parent already has stage chores/);
    }, { formula: true });
  });

  it("deletes the molecule root on a second attempt when the first delete fails", async () => {
    await withFakeBd([parentBead()], async ({ run, readState }) => {
      const { exitCode, stderr } = await run();
      assert.equal(exitCode, 0, stderr);

      const state = await readState();
      const rootId = state.pours[0].rootId;
      assert.deepEqual(state.deleted, [rootId], "the retry deleted the molecule root");
      assert.ok(!state.beads.some((bead) => bead.id === rootId), "the molecule root is gone");
      assert.equal(state.beads.filter((bead) => bead.parent === "parent-1").length, 11);
      assert.match(stderr, new RegExp(`deleted molecule root ${rootId} on retry`));
      assert.doesNotMatch(stderr, /the per-stage path completes the tree/, "a cleanup failure is not a pour failure");
    }, { formula: true, failures: [{ command: "delete", occurrence: 1 }] });
  });

  it("keeps the complete tree, and pours nothing twice, when the molecule root cannot be deleted", async () => {
    await withFakeBd([parentBead()], async ({ run, readState }) => {
      const first = await run();
      assert.equal(first.exitCode, 0, first.stderr);

      const afterFirst = await readState();
      const rootId = afterFirst.pours[0].rootId;
      assert.ok(afterFirst.beads.some((bead) => bead.id === rootId), "the root delete was driven to fail");
      assert.deepEqual(countRoles(afterFirst.beads), ELEVEN_ROLES);
      assert.doesNotMatch(first.stderr, /the per-stage path completes the tree/, "the committed tree is not reported as reverted");
      // The surviving root is the molecule's, not the feature's: bd children <feature>
      // lists the eleven chores and nothing else.
      assert.equal(afterFirst.beads.filter((bead) => bead.parent === "parent-1").length, 11);
      assert.match(first.stderr, new RegExp(`could not delete molecule root ${rootId}`));
      assert.match(first.stderr, new RegExp(`bd delete ${rootId} --force`), "the operator is told how to finish it");

      const second = await run();
      assert.equal(second.exitCode, 0, second.stderr);

      const afterSecond = await readState();
      assert.equal(afterSecond.pours.length, 1, "the re-run does not pour a second molecule");
      assert.deepEqual(countRoles(afterSecond.beads), countRoles(afterFirst.beads), "no chore is duplicated");
      assert.equal(afterSecond.beads.filter((bead) => bead.parent === "parent-1").length, 11);
    }, { formula: true, failures: [{ command: "delete" }] });
  });

  it("falls back to the per-stage path when the formula is absent, and says so once", async () => {
    await withFakeBd([parentBead()], async ({ run, readState }) => {
      const { exitCode, stderr } = await run();
      assert.equal(exitCode, 0, stderr);

      const state = await readState();
      assert.equal(state.pours.length, 0, "nothing was poured");
      assert.deepEqual(countRoles(state.beads), ELEVEN_ROLES);

      const lines = stderr.split("\n").filter((line) => line.startsWith("create-chores:"));
      assert.equal(lines.length, 1, stderr);
      assert.match(lines[0], /per-stage path — no pipeline\.formula\.json in a \.beads\/formulas\/ directory/);
    }, { formula: false });
  });

  it("falls back to the per-stage path when the pour fails, and reports it", async () => {
    await withFakeBd([parentBead()], async ({ dir, run, readState }) => {
      // A formula file bd cannot cook: present, so the script tries the pour, and
      // then the pour fails the way a schema drift would.
      const { writeFile, unlink } = await import("node:fs/promises");
      const formulaPath = join(dir, ".beads", "formulas", "pipeline.formula.json");
      await writeFile(formulaPath, "{ not json");
      try {
        const { exitCode, stderr } = await run();
        assert.equal(exitCode, 0, stderr);

        const state = await readState();
        assert.equal(state.pours.length, 0);
        assert.equal(state.beads.filter((bead) => bead.parent === "parent-1").length, 11);
        assert.match(stderr, /pour of 'pipeline' failed .*the per-stage path completes the tree/);
      } finally {
        await unlink(formulaPath);
      }
    }, { formula: true });
  });
});

describe("the eleven-chore review tree", () => {
  it("expands one bead into eleven chores, with four lenses fanned in by a coordinator", async () => {
    await withFakeBd([parentBead()], async ({ run, readState }) => {
      const { exitCode, stderr } = await run();
      assert.equal(exitCode, 0, stderr);

      const state = await readState();
      const children = state.beads.filter((bead) => bead.parent === "parent-1");
      assert.equal(children.length, 11, "one bead expands to eleven chores");
      assert.deepEqual(countRoles(state.beads), ELEVEN_ROLES);

      const byRole = new Map(children.map((bead) => [roleOf(bead), bead]));
      /** @param {string} role */
      const edges = (role) => {
        const bead = byRole.get(role);
        assert.ok(bead, `the tree has no chore for ${role}`);
        return blockedRoles(state, bead);
      };

      for (const lens of ["review-behaviour", "review-quality", "review-tests", "review-security"]) {
        assert.deepEqual(edges(`stage:${lens}`), ["stage:verify"], `the ${lens} lens reviews what verify proved`);
      }
      assert.deepEqual(
        edges("stage:review-coordinator"),
        ["stage:review-behaviour", "stage:review-quality", "stage:review-security", "stage:review-tests"],
        "the coordinator waits for every lens",
      );
      assert.deepEqual(edges("stage:document"), ["stage:review-coordinator"]);
      assert.deepEqual(edges("lifecycle:feature-pr"), ["stage:document"]);
      assert.deepEqual(edges("stage:post-merge"), ["lifecycle:feature-pr"]);
      assert.deepEqual(edges("stage:housekeeping"), ["lifecycle:feature-pr"]);
    }, { formula: true });
  });

  it("creates nothing and reprints the mapping on a second expansion", async () => {
    await withFakeBd([parentBead()], async ({ run, readState }) => {
      const first = await run();
      assert.equal(first.exitCode, 0, first.stderr);
      const afterFirst = await readState();

      const second = await run();
      assert.equal(second.exitCode, 0, second.stderr);
      const afterSecond = await readState();

      assert.equal(afterSecond.beads.length, afterFirst.beads.length, "no bead is created twice");
      assert.deepEqual(JSON.parse(second.stdout), JSON.parse(first.stdout), "the mapping is unchanged");
      assert.equal(afterSecond.beads.length, 12, "eleven chores plus the bead they hang from");
    }, { formula: true });
  });
});

// The expansion must leave at most one chore per stage however it fails, so these
// drive a reparent (bd update) and a rollback (bd delete) failure together: the
// combination that left a duplicate `stage:` chore behind.
describe("create-chores after the pour fails partway", () => {
  /** One chore per role, and one PR gate — the invariant every path must reach. */
  /** @type {Record<string, number>} */
  const oneChorePerRole = ELEVEN_ROLES;

  it("adopts the step a refused reparent and a refused delete left behind, so the stage keeps exactly one chore", async () => {
    await withFakeBd([parentBead()], async ({ run, readState }) => {
      const { exitCode, stdout, stderr } = await run();
      assert.equal(exitCode, 0, stderr);

      const state = await readState();
      const pouredLens = state.pours[0].idMapping["pipeline.review-behaviour"];

      assert.deepEqual(countRoles(state.beads), oneChorePerRole);
      const lensChores = state.beads.filter((bead) => bead.labels.includes("stage:review-behaviour"));
      assert.deepEqual(
        lensChores.map((bead) => bead.id),
        [pouredLens],
        "the behaviour chore is the poured step, not a second bead created for the same role",
      );
      assert.equal(
        state.beads.filter((bead) => bead.parent === "parent-1").length,
        11,
        "every stage chore is a child of the feature bead",
      );
      assert.deepEqual(
        blockedRoles(state, lensChores[0]),
        ["stage:verify"],
        "the adopted chore is wired into the chain in place of the deleted step",
      );
      assert.equal(JSON.parse(stdout)["review-behaviour"], pouredLens);
      assert.match(stderr, /pour of 'pipeline' failed .*the per-stage path completes the tree/);
    }, { formula: true, failures: [{ command: "update", occurrence: 3 }, { command: "delete", occurrence: 3 }] });
  });

  it("moves every surviving step onto the feature bead when the rollback cannot delete anything", async () => {
    await withFakeBd([parentBead()], async ({ run, readState }) => {
      const { exitCode, stderr } = await run();
      assert.equal(exitCode, 0, stderr);

      const state = await readState();
      const poured = state.pours[0];

      assert.deepEqual(countRoles(state.beads), oneChorePerRole);
      for (const [step, stepId] of Object.entries(poured.idMapping)) {
        if (!step.startsWith("pipeline.")) { continue; }
        const bead = state.beads.find((candidate) => candidate.id === stepId);
        assert.ok(bead, `the poured ${step} step is still in the tree`);
        assert.equal(bead.parent, "parent-1", `${step} was not moved onto the feature bead after the rollback failed`);
      }
      assert.equal(state.beads.filter((bead) => bead.parent === "parent-1").length, 11);
      assert.ok(
        state.beads.some((bead) => bead.id === poured.rootId),
        "the root delete was refused, so the root is still there",
      );
      assert.ok(stderr.includes(`could not delete molecule root ${poured.rootId}`), stderr);
      assert.ok(stderr.includes(`bd delete ${poured.rootId} --force`), "the operator is told how to finish it");
    }, { formula: true, failures: [{ command: "update", occurrence: 3 }, { command: "delete" }] });
  });

  it("adopts a step the pour's id mapping lost, by the stage label the formula gave it", async () => {
    await withFakeBd([parentBead()], async ({ dir, run, readState }) => {
      // One step renamed in the macro, so the pour names every step but `review-tests`
      // and the failure path has only the label to classify that step by.
      const formulaPath = join(dir, ".beads", "formulas", "pipeline.formula.json");
      /** @type {{ steps: Array<{ id: string, depends_on?: string[] }> }} */
      const formula = JSON.parse(await readFile(formulaPath, "utf8"));
      formula.steps = formula.steps.map((step) => ({
        ...step,
        id: step.id === "review-tests" ? "review-tests2" : step.id,
        depends_on: (step.depends_on ?? []).map((dep) => (dep === "review-tests" ? "review-tests2" : dep)),
      }));
      await writeFile(formulaPath, JSON.stringify(formula, null, 2));

      const { exitCode, stdout, stderr } = await run();
      assert.equal(exitCode, 0, stderr);

      const state = await readState();
      const unmapped = state.pours[0].idMapping["pipeline.review-tests2"];
      assert.equal(state.pours[0].idMapping["pipeline.review-tests"], undefined, "the pour named no step for review-tests");

      assert.deepEqual(countRoles(state.beads), oneChorePerRole);
      assert.equal(JSON.parse(stdout)["review-tests"], unmapped, "the tests chore is the step the pour created");
      assert.ok(
        !state.beads.some((bead) => bead.parent === "parent-1" && bead.labels.includes("stage:review-tests")),
        "the update that moves the survivor onto the feature bead was refused, so it is still the root's child",
      );
      assert.ok(stderr.includes(`could not move surviving step ${unmapped}`), stderr);
      assert.ok(stderr.includes(`bd update ${unmapped} --parent parent-1`), "the operator is told how to finish it");
    }, { formula: true, failures: [{ command: "update", occurrence: 1 }, { command: "delete", occurrence: 10 }] });
  });
});
