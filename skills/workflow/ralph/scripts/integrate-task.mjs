// @ts-check
// Integrate one implementation task branch into its owning feature branch.
//
// Ralph cuts every implementation task as `task/<task-id>` from
// `feature/<feature-id>`, each in its own worktree. After the task's document
// stage succeeds, the integrate stage rebases the task branch onto the feature
// branch and fast-forwards the feature branch to it. A conflict aborts the
// rebase and changes nothing, so a failed integration never leaves a half-merged
// feature branch.
//
// Zero dependencies: run with
//   node integrate-task.mjs --task <task-id> --feature <feature-id> [--repo <path>]

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const execFileAsync = promisify(execFile);

const GIT_PATH = process.env.GIT_PATH || 'git';

class UsageError extends Error {}

/**
 * @typedef {object} Worktree
 * @property {string} path
 * @property {string} branch  Branch name without `refs/heads/`.
 */

/**
 * @param {string[]} argv
 * @returns {{ task: string, feature: string, repo: string }}
 */
function parseArgs(argv) {
  /** @type {string | undefined} */
  let task;
  /** @type {string | undefined} */
  let feature;
  let repo = process.cwd();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--task') task = argv[++i];
    else if (arg === '--feature') feature = argv[++i];
    else if (arg === '--repo') repo = argv[++i];
    else throw new UsageError(`unexpected argument: ${arg}`);
  }
  if (!task) throw new UsageError('--task is required');
  if (!feature) throw new UsageError('--feature is required');
  if (!repo) throw new UsageError('--repo needs a value');
  return { task, feature, repo: resolve(repo) };
}

/**
 * @param {string} cwd
 * @param {string[]} args
 * @returns {Promise<{ ok: true, stdout: string } | { ok: false, stderr: string }>}
 */
async function runGit(cwd, args) {
  try {
    const { stdout } = await execFileAsync(GIT_PATH, ['-C', cwd, ...args], { encoding: 'utf-8' });
    return { ok: true, stdout };
  } catch (error) {
    const detail = /** @type {{ stderr?: string, message?: string }} */ (error);
    return { ok: false, stderr: detail.stderr?.trim() || detail.message || String(error) };
  }
}

/**
 * Parse `git worktree list --porcelain` into entries.
 * @param {string} output
 * @returns {Worktree[]}
 */
export function parseWorktrees(output) {
  /** @type {Worktree[]} */
  const worktrees = [];
  /** @type {{ path?: string, branch?: string }} */
  let current = {};
  for (const line of output.split('\n')) {
    if (line.startsWith('worktree ')) current.path = line.slice('worktree '.length).trim();
    else if (line.startsWith('branch refs/heads/')) current.branch = line.slice('branch refs/heads/'.length).trim();
    else if (line.trim() === '') {
      if (current.path && current.branch) worktrees.push({ path: current.path, branch: current.branch });
      current = {};
    }
  }
  if (current.path && current.branch) worktrees.push({ path: current.path, branch: current.branch });
  return worktrees;
}

/**
 * @param {{ task: string, feature: string, repo: string }} options
 * @returns {Promise<{ task: string, feature: string, taskBranch: string, featureBranch: string, commit: string }>}
 */
export async function integrateTask({ task, feature, repo }) {
  const taskBranch = `task/${task}`;
  const featureBranch = `feature/${feature}`;

  const listed = await runGit(repo, ['worktree', 'list', '--porcelain']);
  if (!listed.ok) throw new Error(`could not list worktrees: ${listed.stderr}`);
  const worktrees = parseWorktrees(listed.stdout);
  const taskTree = worktrees.find((entry) => entry.branch === taskBranch);
  const featureTree = worktrees.find((entry) => entry.branch === featureBranch);
  if (!taskTree) throw new Error(`no worktree holds ${taskBranch}`);
  if (!featureTree) throw new Error(`no worktree holds ${featureBranch}`);

  const rebased = await runGit(taskTree.path, ['rebase', featureBranch]);
  if (!rebased.ok) {
    await runGit(taskTree.path, ['rebase', '--abort']);
    throw new Error(`rebasing ${taskBranch} onto ${featureBranch} failed: ${rebased.stderr}`);
  }

  const merged = await runGit(featureTree.path, ['merge', '--ff-only', taskBranch]);
  if (!merged.ok) throw new Error(`merging ${taskBranch} into ${featureBranch} failed: ${merged.stderr}`);

  const head = await runGit(featureTree.path, ['rev-parse', 'HEAD']);
  if (!head.ok) throw new Error(`could not read ${featureBranch} head: ${head.stderr}`);

  return {
    task,
    feature,
    taskBranch,
    featureBranch,
    commit: head.stdout.trim(),
  };
}

const USAGE = [
  'Usage: node integrate-task.mjs --task <task-id> --feature <feature-id> [--repo <path>]',
  '',
  'Rebases task/<task-id> onto feature/<feature-id> and fast-forwards the feature',
  'branch to it. Prints the merged commit as JSON. Exit 0 integrated, 1 failed,',
  '2 usage error.',
  '',
].join('\n');

/**
 * @param {object} options
 * @param {string[]} options.argv
 * @param {(chunk: string) => void} [options.write]
 * @param {(chunk: string) => void} [options.writeError]
 * @returns {Promise<number>}
 */
export async function runCli({
  argv,
  write = (chunk) => process.stdout.write(chunk),
  writeError = (chunk) => process.stderr.write(chunk),
}) {
  if (argv.includes('--help') || argv.includes('-h')) {
    write(USAGE);
    return 0;
  }
  /** @type {{ task: string, feature: string, repo: string }} */
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeError(`integrate-task: ${message}\n\n${USAGE}`);
    return 2;
  }
  try {
    const report = await integrateTask(options);
    write(`${JSON.stringify(report, null, 2)}\n`);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeError(`integrate-task failed: ${message}\n`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli({ argv: process.argv.slice(2) })
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    });
}
