import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { openFeaturePr, runCli } from "../skills/workflow/ralph/scripts/open-feature-pr.mjs";

/** @typedef {(args: string[]) => Promise<string>} Runner */

/** @typedef {object} FakeChild
 * @property {string} id
 * @property {string} [status]
 * @property {string[]} [labels]
 * @property {string} [type]
 */

/**
 * @param {FakeChild[]} children
 * @param {{ title?: string }} [options]
 * @returns {{ runner: Runner, notes: string[][] }}
 */
function fakeBd(children, { title = "Feature" } = {}) {
  /** @type {string[][]} */
  const notes = [];
  /** @type {Runner} */
  const runner = async (args) => {
    if (args[0] === "children") return JSON.stringify(children);
    if (args[0] === "show") return JSON.stringify([{ id: args[1], title }]);
    if (args[0] === "note") {
      notes.push(args);
      return "";
    }
    throw new Error(`unexpected bd call: ${args.join(" ")}`);
  };
  return { runner, notes };
}

/**
 * @param {{ defaultBranch?: string, existingUrl?: string | null, createdUrl?: string }} [options]
 * @returns {{ runner: Runner, calls: string[][] }}
 */
function fakeGh({ defaultBranch = "main", existingUrl = null, createdUrl = "https://example.test/feature/feature-1/pull/42" } = {}) {
  /** @type {string[][]} */
  const calls = [];
  /** @type {Runner} */
  const runner = async (args) => {
    calls.push(args);
    if (args[0] === "repo" && args[1] === "view") {
      return JSON.stringify({ defaultBranchRef: { name: defaultBranch } });
    }
    if (args[0] === "pr" && args[1] === "view") {
      if (existingUrl === null) throw new Error("no pull requests found for branch");
      return JSON.stringify({ url: existingUrl, state: "OPEN" });
    }
    if (args[0] === "pr" && args[1] === "create") {
      return `${createdUrl}\n`;
    }
    throw new Error(`unexpected gh call: ${args.join(" ")}`);
  };
  return { runner, calls };
}

/**
 * @returns {{ runner: Runner, calls: string[][] }}
 */
function fakeGit() {
  /** @type {string[][]} */
  const calls = [];
  /** @type {Runner} */
  const runner = async (args) => {
    calls.push(args);
    return "";
  };
  return { runner, calls };
}

describe("openFeaturePr", () => {
  it("does no work while any implementation task under the feature is still open", async () => {
    const bd = fakeBd([
      { id: "task-1", status: "closed", labels: ["execution:afk"], type: "task" },
      { id: "task-2", status: "open", labels: ["execution:afk"], type: "task" },
      { id: "gate-1", status: "open", labels: ["execution:hitl", "lifecycle:feature-pr"], type: "task" },
    ]);
    const gh = fakeGh();
    const git = fakeGit();

    const report = await openFeaturePr({
      feature: "feature-1",
      repo: "/repo",
      gh: gh.runner,
      bd: bd.runner,
      git: git.runner,
    });

    assert.equal(report.outcome, "not-ready");
    assert.equal(report.exitCode, 3);
    assert.deepEqual(report.openTasks, ["task-2"]);
    assert.deepEqual(gh.calls, []);
    assert.deepEqual(git.calls, []);
    assert.deepEqual(bd.notes, []);
  });

  it("ignores an open execution:hitl planning bead when deciding readiness", async () => {
    const bd = fakeBd([
      { id: "task-1", status: "closed", labels: ["execution:afk"], type: "task" },
      { id: "plan-1", status: "open", labels: ["execution:hitl"], type: "task" },
      { id: "gate-1", status: "open", labels: ["execution:hitl", "lifecycle:feature-pr"], type: "task" },
    ]);
    const gh = fakeGh();
    const git = fakeGit();
    const report = await openFeaturePr({
      feature: "feature-1",
      repo: "/repo",
      gh: gh.runner,
      bd: bd.runner,
      git: git.runner,
    });
    assert.equal(report.outcome, "opened");
    assert.equal(report.exitCode, 0);
    assert.deepEqual(report.openTasks, []);
  });

  it("opens one PR from feature/<feature-id> into the default branch and records the URL on the gate", async () => {
    const bd = fakeBd([
      { id: "task-1", status: "closed", labels: ["execution:afk"], type: "task" },
      { id: "task-2", status: "closed", labels: ["execution:afk"], type: "task" },
      { id: "plan-1", status: "closed", labels: ["execution:hitl"], type: "task" },
      { id: "gate-1", status: "open", labels: ["execution:hitl", "lifecycle:feature-pr"], type: "task" },
    ]);
    const gh = fakeGh({ defaultBranch: "trunk" });
    const git = fakeGit();

    const report = await openFeaturePr({
      feature: "feature-1",
      repo: "/repo",
      gh: gh.runner,
      bd: bd.runner,
      git: git.runner,
    });

    assert.equal(report.outcome, "opened");
    assert.equal(report.exitCode, 0);
    assert.equal(report.branch, "feature/feature-1");
    assert.equal(report.base, "trunk");
    assert.equal(report.url, "https://example.test/feature/feature-1/pull/42");
    assert.equal(report.gate, "gate-1");

    assert.deepEqual(git.calls, [["-C", "/repo", "push", "-u", "origin", "feature/feature-1"]]);
    const creates = gh.calls.filter((call) => call[0] === "pr" && call[1] === "create");
    assert.equal(creates.length, 1, "gh pr create was called exactly once");
    const [create] = creates;
    assert.equal(create[create.indexOf("--base") + 1], "trunk");
    assert.equal(create[create.indexOf("--head") + 1], "feature/feature-1");
    assert.equal(
      gh.calls.flat().some((arg) => arg.includes("epic/")),
      false,
      "no epic branch or epic PR is created",
    );
    assert.deepEqual(bd.notes, [
      ["note", "gate-1", "PR: https://example.test/feature/feature-1/pull/42"],
    ], "the gate note records the created PR's URL");
  });

  it("reuses an existing feature PR instead of opening a second one", async () => {
    const bd = fakeBd([
      { id: "task-1", status: "closed", labels: ["execution:afk"], type: "task" },
      { id: "gate-1", status: "open", labels: ["execution:hitl", "lifecycle:feature-pr"], type: "task" },
    ]);
    const gh = fakeGh({ existingUrl: "https://example.test/feature/feature-1/pull/7" });
    const git = fakeGit();

    const report = await openFeaturePr({
      feature: "feature-1",
      repo: "/repo",
      gh: gh.runner,
      bd: bd.runner,
      git: git.runner,
    });

    assert.equal(report.outcome, "existing");
    assert.equal(report.url, "https://example.test/feature/feature-1/pull/7");
    assert.equal(
      gh.calls.some((call) => call[0] === "pr" && call[1] === "create"),
      false,
      "no second PR is created",
    );
    assert.deepEqual(bd.notes, [
      ["note", "gate-1", "PR: https://example.test/feature/feature-1/pull/7"],
    ]);
  });
});

describe("open-feature-pr CLI", () => {
  it("returns exit 3 with the JSON report when the feature is not ready", async () => {
    const bd = fakeBd([
      { id: "task-1", status: "open", labels: ["execution:afk"], type: "task" },
      { id: "gate-1", status: "open", labels: ["execution:hitl", "lifecycle:feature-pr"], type: "task" },
    ]);
    const gh = fakeGh();
    const git = fakeGit();
    let out = "";
    let err = "";

    const code = await runCli({
      argv: ["--feature", "feature-1", "--repo", "/repo"],
      gh: gh.runner,
      bd: bd.runner,
      git: git.runner,
      write: (chunk) => { out += chunk; },
      writeError: (chunk) => { err += chunk; },
    });

    assert.equal(code, 3);
    assert.equal(err, "");
    assert.equal(JSON.parse(out).outcome, "not-ready");
  });

  it("exits 2 and prints usage when --feature is missing", async () => {
    let out = "";
    let err = "";

    const code = await runCli({
      argv: ["--repo", "/repo"],
      write: (chunk) => { out += chunk; },
      writeError: (chunk) => { err += chunk; },
    });

    assert.equal(code, 2);
    assert.equal(out, "");
    assert.match(err, /--feature is required/);
  });
});
