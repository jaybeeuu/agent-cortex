import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { createTempRoot } from "./helpers/temp-root.mjs";

const testDir = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(testDir, "..", "skills", "workflow", "ralph", "scripts", "integrate-task.mjs");
const tempRoot = createTempRoot("integrate-task-");

/**
 * @param {string} cwd
 * @param {string[]} args
 * @returns {Promise<{ exitCode: number, stdout: string, stderr: string }>}
 */
function git(cwd, args) {
  return new Promise((resolve) => {
    execFile("git", args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }, (error, stdout, stderr) => {
      resolve({ exitCode: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr });
    });
  });
}

/** @param {string} cwd @param {string[]} args @returns {Promise<void>} */
async function gitOk(cwd, args) {
  const result = await git(cwd, args);
  assert.equal(result.exitCode, 0, `git ${args.join(" ")} failed: ${result.stderr}`);
}

/** @param {string} cwd @param {string[]} args @returns {Promise<{ exitCode: number, stdout: string, stderr: string }>} */
function runIntegrate(cwd, args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, ...args], { cwd }, (error, stdout, stderr) => {
      resolve({ exitCode: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr });
    });
  });
}

/**
 * Build a repository with a main checkout, a feature worktree, and one task
 * worktree cut from the feature branch.
 * @param {string} taskId
 * @returns {Promise<{ main: string, featureWorktree: string, taskWorktree: string }>}
 */
async function createWorktrees(taskId) {
  const main = await tempRoot.createWorkspace();
  await gitOk(main, ["init", "-b", "main"]);
  await gitOk(main, ["config", "user.email", "test@example.test"]);
  await gitOk(main, ["config", "user.name", "Test"]);
  await gitOk(main, ["config", "commit.gpgsign", "false"]);
  await writeFile(join(main, "README.md"), "base\n");
  await gitOk(main, ["add", "README.md"]);
  await gitOk(main, ["commit", "-m", "initial"]);

  const featureWorktree = join(main, ".agent-cortex", "worktrees", "feature-1");
  await mkdir(dirname(featureWorktree), { recursive: true });
  await gitOk(main, ["worktree", "add", featureWorktree, "-b", "feature/feature-1", "main"]);

  const taskWorktree = join(main, ".agent-cortex", "worktrees", taskId);
  await gitOk(main, ["worktree", "add", taskWorktree, "-b", `task/${taskId}`, "feature/feature-1"]);
  return { main, featureWorktree, taskWorktree };
}

describe("integrate-task", () => {
  it("rebases task/<task-id> onto feature/<feature-id> and fast-forwards the feature branch to it", async () => {
    const { main, featureWorktree, taskWorktree } = await createWorktrees("task-1");

    await writeFile(join(taskWorktree, "task.txt"), "task work\n");
    await gitOk(taskWorktree, ["add", "task.txt"]);
    await gitOk(taskWorktree, ["commit", "-m", "task work"]);

    await writeFile(join(featureWorktree, "feature.txt"), "feature work\n");
    await gitOk(featureWorktree, ["add", "feature.txt"]);
    await gitOk(featureWorktree, ["commit", "-m", "feature work"]);
    const featureBefore = (await git(featureWorktree, ["rev-parse", "HEAD"])).stdout.trim();

    const result = await runIntegrate(main, [
      "--repo", main,
      "--task", "task-1",
      "--feature", "feature-1",
    ]);

    assert.equal(result.exitCode, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.taskBranch, "task/task-1");
    assert.equal(report.featureBranch, "feature/feature-1");
    const head = (await git(featureWorktree, ["rev-parse", "HEAD"])).stdout.trim();
    assert.equal(report.commit, head);

    const ancestor = await git(taskWorktree, ["merge-base", "--is-ancestor", featureBefore, "task/task-1"]);
    assert.equal(ancestor.exitCode, 0, "the task branch was rebased onto the feature branch");
    assert.equal((await git(featureWorktree, ["log", "-1", "--format=%s"])).stdout.trim(), "task work");
    const files = (await git(featureWorktree, ["ls-files"])).stdout;
    assert.match(files, /task\.txt/);
    assert.match(files, /feature\.txt/);
  });

  it("aborts a conflicting rebase and leaves the feature branch unchanged", async () => {
    const { main, featureWorktree, taskWorktree } = await createWorktrees("task-2");

    await writeFile(join(taskWorktree, "README.md"), "task version\n");
    await gitOk(taskWorktree, ["add", "README.md"]);
    await gitOk(taskWorktree, ["commit", "-m", "task edit"]);

    await writeFile(join(featureWorktree, "README.md"), "feature version\n");
    await gitOk(featureWorktree, ["add", "README.md"]);
    await gitOk(featureWorktree, ["commit", "-m", "feature edit"]);
    const featureHead = (await git(featureWorktree, ["rev-parse", "HEAD"])).stdout.trim();

    const result = await runIntegrate(main, [
      "--repo", main,
      "--task", "task-2",
      "--feature", "feature-1",
    ]);

    assert.equal(result.exitCode, 1);
    assert.match(result.stderr, /rebasing task\/task-2 onto feature\/feature-1 failed/);
    assert.equal((await git(featureWorktree, ["rev-parse", "HEAD"])).stdout.trim(), featureHead);
    const status = await git(taskWorktree, ["status", "--porcelain"]);
    assert.equal(status.stdout.trim(), "", "the aborted rebase leaves a clean task worktree");
  });

  it("fails when the task worktree is missing", async () => {
    const main = await tempRoot.createWorkspace();
    await gitOk(main, ["init", "-b", "main"]);

    const result = await runIntegrate(main, [
      "--repo", main,
      "--task", "missing-task",
      "--feature", "missing-feature",
    ]);

    assert.equal(result.exitCode, 1);
    assert.match(result.stderr, /no worktree holds task\/missing-task/);
  });

  it("fails when the feature worktree is missing but the task worktree exists", async () => {
    const { main, featureWorktree } = await createWorktrees("task-3");
    await gitOk(main, ["worktree", "remove", featureWorktree]);

    const result = await runIntegrate(main, [
      "--repo", main,
      "--task", "task-3",
      "--feature", "feature-1",
    ]);

    assert.equal(result.exitCode, 1);
    assert.match(result.stderr, /no worktree holds feature\/feature-1/);
  });
});
