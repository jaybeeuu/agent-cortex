// @ts-check
// Open the single feature PR when every implementation task under the feature is closed.
//
// The feature PR is `feature/<feature-id>` into the repository's default branch.
// No epic integration branch and no epic PR exist: features target the default
// branch directly. The PR URL is recorded on the feature's `lifecycle:feature-pr`
// gate bead so the human reviewer has the link.
//
// Exit codes: 0 opened or reused an existing PR, 1 failure, 2 usage error,
// 3 not ready (at least one implementation task is still open).
//
// Zero dependencies: run with
//   node open-feature-pr.mjs --feature <feature-id> [--repo <path>] [--title <title>] [--body <body>]

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const execFileAsync = promisify(execFile);

const GH_PATH = process.env.GH_PATH || 'gh';
const BD_PATH = process.env.BD_PATH || 'bd';
const GIT_PATH = process.env.GIT_PATH || 'git';

const FEATURE_GATE_LABEL = 'lifecycle:feature-pr';
const DEFAULT_BASE_BRANCH = 'main';

class UsageError extends Error {}

/** @typedef {(args: string[]) => Promise<string>} Runner */

/**
 * @typedef {object} ChildBead
 * @property {string} id
 * @property {string} [status]
 * @property {string[]} [labels]
 * @property {string} [type]
 * @property {string} [issue_type]
 */

/**
 * @typedef {object} OpenReport
 * @property {'opened' | 'existing' | 'not-ready'} outcome
 * @property {number} exitCode
 * @property {string} feature
 * @property {string} branch
 * @property {string | null} base
 * @property {string | null} url
 * @property {string[]} openTasks
 * @property {string} gate
 */

/**
 * @param {ChildBead} child
 * @returns {boolean}
 */
function isImplementationTask(child) {
  const labels = child.labels ?? [];
  if (!labels.includes('execution:afk')) return false;
  if (labels.some((label) => label.startsWith('stage:') || label.startsWith('lifecycle:'))) return false;
  const type = child.issue_type ?? child.type;
  return type === undefined || type === 'task';
}

/** @type {Runner} */
async function runGh(args) {
  const { stdout } = await execFileAsync(GH_PATH, args, { encoding: 'utf-8' });
  return stdout;
}

/** @type {Runner} */
async function runBd(args) {
  const { stdout } = await execFileAsync(BD_PATH, args, { encoding: 'utf-8' });
  return stdout;
}

/** @type {Runner} */
async function runGit(args) {
  const { stdout } = await execFileAsync(GIT_PATH, args, { encoding: 'utf-8' });
  return stdout;
}

/**
 * @param {string} output  `gh pr create` stdout
 * @returns {string | null}
 */
function extractUrl(output) {
  const urls = output.match(/https?:\/\/\S+/g) ?? [];
  const clean = urls.map((url) => url.replace(/[),.;]+$/, ''));
  return clean.at(-1) ?? null;
}

/**
 * @param {object} options
 * @param {string} options.feature
 * @param {string} [options.repo]
 * @param {string} [options.title]
 * @param {string} [options.body]
 * @param {Runner} [options.gh]
 * @param {Runner} [options.bd]
 * @param {Runner} [options.git]
 * @returns {Promise<OpenReport>}
 */
export async function openFeaturePr({
  feature,
  repo = process.cwd(),
  title,
  body,
  gh = runGh,
  bd = runBd,
  git = runGit,
}) {
  const branch = `feature/${feature}`;
  const children = /** @type {ChildBead[]} */ (JSON.parse(await bd(['children', feature, '--json'])));

  const openTasks = children
    .filter(isImplementationTask)
    .filter((child) => child.status !== 'closed')
    .map((child) => child.id);

  const gate = children.find((child) => (child.labels ?? []).includes(FEATURE_GATE_LABEL));
  if (!gate) {
    return {
      outcome: 'not-ready',
      exitCode: 3,
      feature,
      branch,
      base: null,
      url: null,
      openTasks,
      gate: '',
    };
  }

  if (openTasks.length > 0 || !children.some(isImplementationTask)) {
    return {
      outcome: 'not-ready',
      exitCode: 3,
      feature,
      branch,
      base: null,
      url: null,
      openTasks,
      gate: gate.id,
    };
  }

  const repository = JSON.parse(await gh(['repo', 'view', '--json', 'defaultBranchRef']));
  const base = typeof repository?.defaultBranchRef?.name === 'string' && repository.defaultBranchRef.name !== ''
    ? repository.defaultBranchRef.name
    : DEFAULT_BASE_BRANCH;

  let prTitle = title;
  if (!prTitle) {
    const shown = JSON.parse(await bd(['show', feature, '--json']));
    const bead = Array.isArray(shown) ? shown[0] : shown;
    prTitle = `[${feature}] ${typeof bead?.title === 'string' && bead.title !== '' ? bead.title : 'Feature'}`;
  }
  const prBody = body ?? `Collates the closed implementation tasks of ${feature} into one feature PR.`;

  await git(['-C', resolve(repo), 'push', '-u', 'origin', branch]);

  let url = null;
  let outcome = /** @type {'opened' | 'existing'} */ ('opened');
  try {
    const existing = JSON.parse(await gh(['pr', 'view', branch, '--json', 'url,state']));
    if (typeof existing?.url === 'string' && existing.url !== '') {
      url = existing.url;
      outcome = 'existing';
    }
  } catch {
    // No PR for this branch yet: create it below.
  }

  if (url === null) {
    const created = await gh([
      'pr', 'create',
      '--base', base,
      '--head', branch,
      '--title', prTitle,
      '--body', prBody,
    ]);
    url = extractUrl(created);
    if (url === null) throw new Error(`gh pr create printed no PR URL: ${created.trim()}`);
  }

  await bd(['note', gate.id, `PR: ${url}`]);

  return {
    outcome,
    exitCode: 0,
    feature,
    branch,
    base,
    url,
    openTasks: [],
    gate: gate.id,
  };
}

const USAGE = [
  'Usage: node open-feature-pr.mjs --feature <feature-id> [--repo <path>] [--title <title>] [--body <body>]',
  '',
  'When every implementation task under the feature is closed, opens or reuses one PR',
  'from feature/<feature-id> into the repository default branch and records its URL',
  'on the lifecycle:feature-pr gate. Exit 0 opened/existing, 1 failed, 2 usage,',
  '3 not ready.',
  '',
].join('\n');

/**
 * @param {string[]} argv
 * @returns {{ feature: string, repo: string, title?: string, body?: string }}
 */
function parseArgs(argv) {
  /** @type {string | undefined} */
  let feature;
  let repo = process.cwd();
  /** @type {string | undefined} */
  let title;
  /** @type {string | undefined} */
  let body;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--feature') feature = argv[++i];
    else if (arg === '--repo') repo = argv[++i];
    else if (arg === '--title') title = argv[++i];
    else if (arg === '--body') body = argv[++i];
    else throw new UsageError(`unexpected argument: ${arg}`);
  }
  if (!feature) throw new UsageError('--feature is required');
  if (!repo) throw new UsageError('--repo needs a value');
  return { feature, repo, ...(title === undefined ? {} : { title }), ...(body === undefined ? {} : { body }) };
}

/**
 * @param {object} options
 * @param {string[]} options.argv
 * @param {Runner} [options.gh]
 * @param {Runner} [options.bd]
 * @param {Runner} [options.git]
 * @param {(chunk: string) => void} [options.write]
 * @param {(chunk: string) => void} [options.writeError]
 * @returns {Promise<number>}
 */
export async function runCli({
  argv,
  gh,
  bd,
  git,
  write = (chunk) => process.stdout.write(chunk),
  writeError = (chunk) => process.stderr.write(chunk),
}) {
  if (argv.includes('--help') || argv.includes('-h')) {
    write(USAGE);
    return 0;
  }
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeError(`open-feature-pr: ${message}\n\n${USAGE}`);
    return 2;
  }
  try {
    const report = await openFeaturePr({
      ...options,
      ...(gh === undefined ? {} : { gh }),
      ...(bd === undefined ? {} : { bd }),
      ...(git === undefined ? {} : { git }),
    });
    write(`${JSON.stringify(report, null, 2)}\n`);
    return report.exitCode;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeError(`open-feature-pr failed: ${message}\n`);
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
