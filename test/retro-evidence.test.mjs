// Tests for skills/review/retro/scripts/evidence.mjs — the deterministic half of a retro:
// one feature in, one evidence object out, and a gate verdict that names why.
//
// Every case drives the module through `runCli` with an in-memory tracker and a fixture
// session store under the file's temp root, so what is asserted is the object a retro reads.
// The five fixtures the bead names are here: a feature with sessions, one without, one with a
// rejection and a fix round, one clean, and a bead that cannot be read.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, utimes, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { createTempRoot } from './helpers/temp-root.mjs';
import {
  CLAUDE_SESSION_ENV,
  PI_SESSION_ENV,
  SIGNALS,
  EvidenceError,
  UsageError,
  buildEvidence,
  cwdDirectory,
  main,
  parseBeads,
  parseDispatches,
  parseSessionStart,
  runCli,
  sessionRoot,
} from '../skills/review/retro/scripts/evidence.mjs';

const execFileAsync = promisify(execFile);
const tempRoot = createTempRoot('retro-evidence-');

const testDir = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(testDir, '..', 'skills', 'review', 'retro', 'scripts', 'evidence.mjs');

/** The cwd the fixture workers ran in, and the directory each store files it under. */
const WORK_CWD = '/work/feature-x';

const FEATURE_ID = 'agnt-ctx-retro-1';

/** A child-process call that returns stdout. @typedef {(args: string[]) => Promise<string>} Runner */

/** One bead, with only the fields this script reads.
 * @typedef {object} Bead
 * @property {string} id
 * @property {string} [title]
 * @property {string} [status]
 * @property {string} [issue_type]
 * @property {string} [notes]
 * @property {string} [updated_at]
 * @property {string[]} [labels]
 * @property {{ issue_id: string, depends_on_id: string, type: string }[]} [dependencies]
 */

/** The evidence object this script prints, as the assertions read it.
 * @typedef {import('../skills/review/retro/scripts/evidence.mjs').Evidence} Model */

// ─── Fixtures ─────────────────────────────────────────────────────────────────

/**
 * Build one bead with sensible defaults, so a test body shows only the values that explain
 * the case.
 * @param {Partial<Bead>} [overrides]
 * @returns {Bead}
 */
function createBead(overrides = {}) {
  return { id: 'agnt-ctx-child-1', status: 'closed', issue_type: 'chore', labels: [], dependencies: [], ...overrides };
}

/**
 * A feature bead, as `bd show <id> --json` prints it.
 * @param {Partial<Bead>} [overrides]
 * @returns {Bead}
 */
function createFeature(overrides = {}) {
  return {
    id: FEATURE_ID,
    title: 'Retro evidence helper',
    status: 'in_progress',
    issue_type: 'task',
    labels: ['execution:afk'],
    notes: '',
    updated_at: '2026-11-29T21:50:00.000Z',
    dependencies: [],
    ...overrides,
  };
}

/**
 * A tracker double: answers `show` with the feature and `children` with the children, and
 * records the argv of every call.
 * @param {{ feature?: Bead, children?: Bead[] }} [seed]
 * @returns {{ runner: Runner, calls: string[][] }}
 */
function createTracker({ feature = createFeature(), children = [] } = {}) {
  /** @type {string[][]} */
  const calls = [];
  /** @type {Runner} */
  const runner = async (args) => {
    calls.push(args);
    return JSON.stringify(args[0] === 'show' ? [feature] : children);
  };
  return { runner, calls };
}

/**
 * A dispatch record in the shape a ralph worker writes into a bead's trail.
 * @param {{ at: string, worker?: string, kind?: string, cwd?: string, session?: string }} input
 * @returns {string}
 */
function dispatchRecord({ at, worker = 'worker-1', kind = 'stage', cwd = WORK_CWD, session = 'none' }) {
  return `[${at}] dispatched: kind=${kind} worker=${worker}; cwd=${cwd}; session=${session}`;
}

/**
 * Write a session transcript into a fixture store, so the resolver has real files to find. The
 * record a store writes on a file's first line is `firstLine`, its last write is `startedAt`,
 * so neither the case's start time nor its window depends on when the suite runs.
 * @param {{ root: string, harness: 'pi' | 'claude', name: string, startedAt?: string, firstLine?: object, entries?: object[] }} input
 * @returns {Promise<string>}
 */
async function writeSession({ root, harness, name, startedAt, firstLine, entries = [] }) {
  const directory = cwdDirectory({ harness, root, cwd: WORK_CWD });
  await mkdir(directory, { recursive: true });
  const path = join(directory, name);
  const records = [...(firstLine === undefined ? [] : [firstLine]), ...entries];
  await writeFile(path, records.map((record) => `${JSON.stringify(record)}\n`).join(''));
  if (startedAt !== undefined) await utimes(path, new Date(startedAt), new Date(startedAt));
  return path;
}

/**
 * One assistant message as a pi transcript records it: the timestamp on the entry, the usage on
 * the message. A field the case omits is absent from the usage, never zero.
 * @param {{ at: string, input?: number, output?: number, cacheRead?: number, cacheWrite?: number,
 *   reasoning?: number, totalTokens?: number, costTotal?: number }} input
 * @returns {object}
 */
function usageEntry({ at, input, output, cacheRead, cacheWrite, reasoning, totalTokens, costTotal }) {
  /** @type {Record<string, number | { total: number }>} */
  const usage = {};
  if (input !== undefined) usage.input = input;
  if (output !== undefined) usage.output = output;
  if (cacheRead !== undefined) usage.cacheRead = cacheRead;
  if (cacheWrite !== undefined) usage.cacheWrite = cacheWrite;
  if (reasoning !== undefined) usage.reasoning = reasoning;
  if (totalTokens !== undefined) usage.totalTokens = totalTokens;
  if (costTotal !== undefined) usage.cost = { total: costTotal };
  return { type: 'message', id: 'msg-1', timestamp: at, message: { role: 'assistant', usage } };
}

/**
 * Resolve one feature's evidence, searching both stores, against a tracker double.
 * @param {{ feature?: Bead, children?: Bead[], argv?: string[], env?: Record<string, string | undefined>, home?: string }} [input]
 * @returns {Promise<{ evidence: Model, output: string, bdCalls: string[][] }>}
 */
async function evidence({
  feature = createFeature(),
  children = [],
  argv = [],
  env = {},
  home = '/home/someone',
} = {}) {
  const tracker = createTracker({ feature, children });
  const result = await runCli([FEATURE_ID, '--harness', 'both', ...argv], { bd: tracker.runner, env, home });
  return { ...result, bdCalls: tracker.calls };
}

/**
 * The signal the gate printed under one name.
 * @param {Model} model
 * @param {string} name
 */
function signal(model, name) {
  const found = model.gate.signals.find((entry) => entry.name === name);
  assert.ok(found, `the gate printed no ${name} signal`);
  return found;
}

// ─── The evidence object ──────────────────────────────────────────────────────

describe('evidence object', () => {
  it('prints schema 2 with the feature, its children with stages and statuses, and the four gate signals', async () => {
    const model = await evidence({
      children: [
        createBead({ id: 'agnt-ctx-code', title: 'Code', labels: ['stage:code'], status: 'closed' }),
        createBead({ id: 'agnt-ctx-verify', title: 'Verify', labels: ['stage:verify'], status: 'in_progress' }),
      ],
    });

    assert.equal(model.evidence.schemaVersion, 2);
    assert.deepEqual(model.evidence.feature, {
      id: FEATURE_ID,
      title: 'Retro evidence helper',
      status: 'in_progress',
    });
    assert.deepEqual(
      model.evidence.children.map((child) => [child.id, child.stage, child.status]),
      [
        ['agnt-ctx-code', 'code', 'closed'],
        ['agnt-ctx-verify', 'verify', 'in_progress'],
      ],
    );
    assert.deepEqual(
      model.evidence.gate.signals.map((entry) => entry.name),
      [...SIGNALS],
    );
    assert.deepEqual(model.bdCalls, [
      ['show', FEATURE_ID, '--json', '--readonly'],
      ['children', FEATURE_ID, '--json', '--readonly'],
    ]);
  });

  it('prints JSON on stdout, so a caller parses one object', async () => {
    const model = await evidence();
    assert.deepEqual(JSON.parse(model.output), model.evidence);
  });
});

// ─── Sessions ────────────────────────────────────────────────────────────────

describe('sessions', () => {
  it('lists the transcript its dispatch record points at, with the window to read', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'pi-sessions');
    const inWindow = await writeSession({ root, harness: 'pi', name: '2026-11-29T21-38-00-000Z_session-1.jsonl' });
    await writeSession({ root, harness: 'pi', name: '2026-11-29T23-30-00-000Z_session-2.jsonl' });

    const model = await evidence({
      children: [
        createBead({
          id: 'agnt-ctx-code',
          labels: ['stage:code'],
          updated_at: '2026-11-29T21:50:00.000Z',
          notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z', worker: 'worker-9' }),
        }),
      ],
      argv: ['--pi-sessions', root],
    });

    assert.equal(model.evidence.transcripts, true);
    assert.deepEqual(
      model.evidence.sessions.map((session) => [session.path, session.harness, session.bead, session.worker]),
      [[inWindow, 'pi', 'agnt-ctx-code', 'worker-9']],
    );
    assert.equal(model.evidence.sessions[0].from, '2026-11-29T21:38:00.000Z');
    assert.equal(model.evidence.sessions[0].to, '2026-11-29T21:50:00.000Z');
  });

  it('reads the transcript a session reference names, even outside the window', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'pi-sessions');
    const named = await writeSession({ root, harness: 'pi', name: '2026-11-29T23-30-00-000Z_7f3c-session.jsonl' });

    const model = await evidence({
      children: [
        createBead({
          id: 'agnt-ctx-code',
          labels: ['stage:code'],
          notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z', session: '7f3c-session' }),
        }),
      ],
      argv: ['--pi-sessions', root],
    });

    assert.deepEqual(
      model.evidence.sessions.map((session) => session.path),
      [named],
    );
  });

  it('starts a claude session at the timestamp its first record carries, not its last write', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'claude-projects');
    const path = await writeSession({
      root,
      harness: 'claude',
      name: '10b4ccef-92c9-44c7-9b8e-81942a6741a2.jsonl',
      firstLine: { type: 'queue-operation', operation: 'enqueue', timestamp: '2026-11-29T21:38:00.000Z' },
      startedAt: '2026-11-29T21:44:00.000Z',
    });

    const model = await evidence({
      children: [
        createBead({
          id: 'agnt-ctx-code',
          labels: ['stage:code'],
          updated_at: '2026-11-29T21:50:00.000Z',
          notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z' }),
        }),
      ],
      argv: ['--claude-sessions', root],
    });

    assert.deepEqual(
      model.evidence.sessions.map((session) => [session.path, session.startedAt, session.from, session.to]),
      [[path, '2026-11-29T21:38:00.000Z', '2026-11-29T21:38:00.000Z', '2026-11-29T21:50:00.000Z']],
    );
  });

  it('keeps a claude transcript whose last write is later than the owning bead', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'claude-projects');
    const path = await writeSession({
      root,
      harness: 'claude',
      name: 'b1d5e5c0-session.jsonl',
      firstLine: { type: 'queue-operation', operation: 'enqueue', timestamp: '2026-11-29T21:38:00.000Z' },
      startedAt: '2026-11-29T21:55:00.000Z',
    });

    const model = await evidence({
      children: [
        createBead({
          id: 'agnt-ctx-code',
          labels: ['stage:code'],
          updated_at: '2026-11-29T21:50:00.000Z',
          notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z' }),
        }),
      ],
      argv: ['--claude-sessions', root],
    });

    assert.equal(model.evidence.transcripts, true);
    assert.deepEqual(
      model.evidence.sessions.map((session) => session.path),
      [path],
    );
  });

  it('resolves a session reference written as a path, or without its .jsonl suffix', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'claude-projects');
    const path = await writeSession({
      root,
      harness: 'claude',
      name: '2026-11-29T21-38-00-000Z_abc-session.jsonl',
      firstLine: { type: 'queue-operation', operation: 'enqueue', timestamp: '2026-11-29T21:38:00.000Z' },
      startedAt: '2026-11-29T21:44:00.000Z',
    });
    /** The dispatch record naming the transcript in one of the shapes a worker may write. @param {string} session */
    const dispatchedTo = (session) => [
      createBead({
        id: 'agnt-ctx-code',
        labels: ['stage:code'],
        updated_at: '2026-11-29T21:50:00.000Z',
        notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z', session }),
      }),
    ];

    const byPath = await evidence({ children: dispatchedTo(path), argv: ['--claude-sessions', root] });
    const byStem = await evidence({
      children: dispatchedTo(path.slice(0, -'.jsonl'.length)),
      argv: ['--claude-sessions', root],
    });

    assert.deepEqual(
      [byPath.evidence.sessions.map((session) => session.path), byStem.evidence.sessions.map((session) => session.path)],
      [[path], [path]],
    );
  });

  it('finds a pi transcript filed under a Windows drive path', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'pi-sessions');
    const directory = join(root, '--C--Users-me-src-app--');
    await mkdir(directory, { recursive: true });
    const path = join(directory, '2026-11-29T21-38-00-000Z_session-1.jsonl');
    await writeFile(path, '');

    const model = await evidence({
      children: [
        createBead({
          id: 'agnt-ctx-code',
          labels: ['stage:code'],
          updated_at: '2026-11-29T21:50:00.000Z',
          notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z', cwd: 'C:\\Users\\me\\src\\app' }),
        }),
      ],
      argv: ['--pi-sessions', root],
    });

    assert.deepEqual(
      model.evidence.sessions.map((session) => session.path),
      [path],
    );
  });

  it('finds a feature with no recorded sessions and says transcripts are absent', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'pi-sessions');
    await writeSession({ root, harness: 'pi', name: '2026-11-29T21-38-00-000Z_session-1.jsonl' });

    const model = await evidence({ argv: ['--pi-sessions', root] });

    assert.deepEqual(model.evidence.sessions, []);
    assert.equal(model.evidence.transcripts, false);
  });

  it('files a cwd the way each harness names it', () => {
    assert.equal(cwdDirectory({ harness: 'pi', root: '/sessions', cwd: '/work/feature-x' }), '/sessions/--work-feature-x--');
    assert.equal(cwdDirectory({ harness: 'claude', root: '/projects', cwd: '/work/feature-x' }), '/projects/-work-feature-x');
  });

  it('keeps a dot in the pi directory name and munges it to a dash in the claude one', () => {
    const cwd = '/home/someone/src/app/.agent-cortex/worktrees/task-1';

    assert.equal(
      cwdDirectory({ harness: 'pi', root: '/sessions', cwd }),
      '/sessions/--home-someone-src-app-.agent-cortex-worktrees-task-1--',
    );
    assert.equal(
      cwdDirectory({ harness: 'claude', root: '/projects', cwd }),
      '/projects/-home-someone-src-app--agent-cortex-worktrees-task-1',
    );
  });

  it('truncates and hashes a claude directory name longer than 200 characters, as Claude Code does', () => {
    const cwd =
      '/home/someone/src/agent-cortex/packages/a-very-long-package-name/src/features/a-feature-with-a-long-name/implementations/an-implementation-with-a-really-long-name/.agent-cortex/worktrees/agnt-ctx-h2t8-2';

    assert.equal(
      cwdDirectory({ harness: 'claude', root: '/projects', cwd }),
      '/projects/-home-someone-src-agent-cortex-packages-a-very-long-package-name-src-features-a-feature-with-a-long-name-implementations-an-implementation-with-a-really-long-name--agent-cortex-worktrees-agnt-ctx-h2t8-tjw0m6',
    );
  });

  it('finds the claude transcript of a cwd containing a dot', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'claude-projects');
    const cwd = '/home/someone/src/app/.agent-cortex/worktrees/task-1';
    const directory = join(root, '-home-someone-src-app--agent-cortex-worktrees-task-1');
    await mkdir(directory, { recursive: true });
    const path = join(directory, 'b1d5e5c0-session.jsonl');
    await writeFile(path, '');
    await utimes(path, new Date('2026-11-29T21:39:00.000Z'), new Date('2026-11-29T21:39:00.000Z'));

    const model = await evidence({
      children: [
        createBead({
          id: 'agnt-ctx-code',
          labels: ['stage:code'],
          updated_at: '2026-11-29T21:50:00.000Z',
          notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z', cwd }),
        }),
      ],
      argv: ['--claude-sessions', root],
    });

    assert.equal(model.evidence.transcripts, true);
    assert.deepEqual(
      model.evidence.sessions.map((session) => session.path),
      [path],
    );
  });
});

// ─── Cost ────────────────────────────────────────────────────────────────────

describe('cost', () => {
  it('costs one stage from its session: billed tokens, peak context, dollars and wall clock', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'pi-sessions');
    const path = await writeSession({
      root,
      harness: 'pi',
      name: '2026-11-29T21-38-00-000Z_stage-code.jsonl',
      entries: [
        usageEntry({
          at: '2026-11-29T21:39:00.000Z',
          input: 100,
          output: 10,
          cacheRead: 5,
          cacheWrite: 2,
          reasoning: 3,
          totalTokens: 5000,
          costTotal: 0.5,
        }),
        usageEntry({
          at: '2026-11-29T21:45:00.000Z',
          input: 200,
          output: 20,
          cacheRead: 7,
          cacheWrite: 1,
          reasoning: 4,
          totalTokens: 6000,
          costTotal: 0.25,
        }),
      ],
    });

    const model = await evidence({
      children: [
        createBead({
          id: 'agnt-ctx-code',
          labels: ['stage:code'],
          updated_at: '2026-11-29T21:50:00.000Z',
          notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z' }),
        }),
      ],
      argv: ['--pi-sessions', root],
    });

    assert.deepEqual(model.evidence.cost.stages, [
      {
        stage: 'code',
        bead: 'agnt-ctx-code',
        sessions: 1,
        usageLines: 2,
        billedTokens: 352,
        peakContext: 6000,
        usd: 0.75,
        startedAt: '2026-11-29T21:39:00.000Z',
        endedAt: '2026-11-29T21:45:00.000Z',
        durationMs: 360000,
        reason: null,
      },
    ]);
    assert.deepEqual(model.evidence.cost.sessions, [
      {
        path,
        harness: 'pi',
        bead: 'agnt-ctx-code',
        stage: 'code',
        usageLines: 2,
        billedTokens: 352,
        peakContext: 6000,
        usd: 0.75,
        startedAt: '2026-11-29T21:39:00.000Z',
        endedAt: '2026-11-29T21:45:00.000Z',
        durationMs: 360000,
        reason: null,
      },
    ]);
    assert.deepEqual(model.evidence.totals, {
      sessions: 1,
      violations: 0,
      usageLines: 2,
      billedTokens: 352,
      peakContext: 6000,
      usd: 0.75,
      startedAt: '2026-11-29T21:39:00.000Z',
      endedAt: '2026-11-29T21:45:00.000Z',
      durationMs: 360000,
      reason: null,
    });
  });

  it('folds three workers on one stage into the highest peak, the earliest start, the latest end and every usage line', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'pi-sessions');
    // The peaks are not monotonic in time (6000 then 5000 then 1500), the first worker
    // finishes first while the second finishes last, and the second file's entries are written
    // newest first. A positional rule and an extremal rule therefore disagree on every measure.
    await writeSession({
      root,
      harness: 'pi',
      name: '2026-11-29T21-38-00-000Z_first-worker.jsonl',
      entries: [
        usageEntry({ at: '2026-11-29T21:39:00.000Z', input: 100, totalTokens: 6000, costTotal: 0.5 }),
        usageEntry({ at: '2026-11-29T21:41:00.000Z', input: 110, totalTokens: 3000, costTotal: 0.25 }),
      ],
    });
    await writeSession({
      root,
      harness: 'pi',
      name: '2026-11-29T21-44-00-000Z_middle-worker.jsonl',
      entries: [
        usageEntry({ at: '2026-11-29T22:05:00.000Z', input: 200, totalTokens: 2000, costTotal: 0.5 }),
        usageEntry({ at: '2026-11-29T21:45:00.000Z', input: 300, totalTokens: 5000, costTotal: 1 }),
      ],
    });
    await writeSession({
      root,
      harness: 'pi',
      name: '2026-11-29T21-50-00-000Z_last-worker.jsonl',
      entries: [
        usageEntry({ at: '2026-11-29T21:51:00.000Z', input: 50, totalTokens: 1500, costTotal: 0.1 }),
        usageEntry({ at: '2026-11-29T21:52:00.000Z', input: 60, totalTokens: 900, costTotal: 0.2 }),
        usageEntry({ at: '2026-11-29T21:56:00.000Z', input: 70, totalTokens: 1200, costTotal: 0.3 }),
      ],
    });

    const model = await evidence({
      children: [
        createBead({
          id: 'agnt-ctx-code',
          labels: ['stage:code'],
          updated_at: '2026-11-29T22:10:00.000Z',
          notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z' }),
        }),
      ],
      argv: ['--pi-sessions', root],
    });

    assert.deepEqual(
      model.evidence.cost.sessions.map((session) => [
        session.peakContext,
        session.usageLines,
        session.startedAt,
        session.endedAt,
      ]),
      [
        [6000, 2, '2026-11-29T21:39:00.000Z', '2026-11-29T21:41:00.000Z'],
        [5000, 2, '2026-11-29T21:45:00.000Z', '2026-11-29T22:05:00.000Z'],
        [1500, 3, '2026-11-29T21:51:00.000Z', '2026-11-29T21:56:00.000Z'],
      ],
    );

    const stage = model.evidence.cost.stages[0];
    assert.equal(stage.sessions, 3);
    assert.equal(stage.usageLines, 7);
    assert.equal(stage.billedTokens, 890);
    assert.equal(stage.peakContext, 6000);
    assert.equal(stage.usd, 2.85);
    assert.equal(stage.startedAt, '2026-11-29T21:39:00.000Z');
    assert.equal(stage.endedAt, '2026-11-29T22:05:00.000Z');
    assert.equal(stage.durationMs, 1560000);

    assert.equal(model.evidence.totals.sessions, 3);
    assert.equal(model.evidence.totals.usageLines, 7);
    assert.equal(model.evidence.totals.billedTokens, 890);
    assert.equal(model.evidence.totals.peakContext, 6000);
    assert.equal(model.evidence.totals.usd, 2.85);
    assert.equal(model.evidence.totals.startedAt, '2026-11-29T21:39:00.000Z');
    assert.equal(model.evidence.totals.endedAt, '2026-11-29T22:05:00.000Z');
    assert.equal(model.evidence.totals.durationMs, 1560000);
  });

  it('takes the highest peak of a session whose context falls, not the last entry it read', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'pi-sessions');
    await writeSession({
      root,
      harness: 'pi',
      name: '2026-11-29T21-38-00-000Z_falling-context.jsonl',
      entries: [
        usageEntry({ at: '2026-11-29T21:39:00.000Z', input: 100, totalTokens: 6000 }),
        usageEntry({ at: '2026-11-29T21:45:00.000Z', input: 200, totalTokens: 3000 }),
      ],
    });

    const model = await evidence({
      children: [
        createBead({
          id: 'agnt-ctx-code',
          labels: ['stage:code'],
          updated_at: '2026-11-29T21:50:00.000Z',
          notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z' }),
        }),
      ],
      argv: ['--pi-sessions', root],
    });

    assert.equal(model.evidence.cost.sessions[0].peakContext, 6000);
    assert.equal(model.evidence.cost.stages[0].peakContext, 6000);
    assert.equal(model.evidence.totals.peakContext, 6000);
  });

  it('reports a session that covers two stage chores, costs neither stage and totals it once', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'pi-sessions');
    const path = await writeSession({
      root,
      harness: 'pi',
      name: '2026-11-29T21-38-00-000Z_shared.jsonl',
      entries: [usageEntry({ at: '2026-11-29T21:39:00.000Z', input: 100, output: 10, totalTokens: 5000, costTotal: 0.5 })],
    });
    const dispatchedAt = '2026-11-29T21:37:00.000Z';

    const model = await evidence({
      children: [
        createBead({
          id: 'agnt-ctx-code',
          labels: ['stage:code'],
          updated_at: '2026-11-29T21:50:00.000Z',
          notes: dispatchRecord({ at: dispatchedAt }),
        }),
        createBead({
          id: 'agnt-ctx-verify',
          labels: ['stage:verify'],
          updated_at: '2026-11-29T21:50:00.000Z',
          notes: dispatchRecord({ at: dispatchedAt, worker: 'worker-2' }),
        }),
      ],
      argv: ['--pi-sessions', root],
    });

    assert.deepEqual(model.evidence.cost.violations, [
      {
        path,
        stages: ['agnt-ctx-code', 'agnt-ctx-verify'],
        why: 'one session covers 2 stage chores: agnt-ctx-code, agnt-ctx-verify',
      },
    ]);
    assert.deepEqual(
      model.evidence.cost.stages.map((entry) => [entry.stage, entry.sessions, entry.billedTokens]),
      [
        ['code', 0, null],
        ['verify', 0, null],
      ],
    );
    // The session names no stage, and says why, so a consumer grouping the sessions by stage
    // cannot attribute it to one of the stages that refused it.
    assert.equal(model.evidence.cost.sessions[0].stage, null);
    assert.equal(model.evidence.cost.sessions[0].reason, 'its session covers 2 stage chores');
    // Each refused stage names the breach, not an absence of a session.
    for (const entry of model.evidence.cost.stages) {
      assert.match(entry.reason ?? '', /its session covers more than one stage chore/);
      assert.doesNotMatch(entry.reason ?? '', /no session is attributed/);
    }
    assert.equal(model.evidence.totals.sessions, 1);
    assert.equal(model.evidence.totals.violations, 1);
    assert.equal(model.evidence.totals.billedTokens, 110);
  });

  it('leaves the usage measures null and says why, and keeps the wall clock the window does carry', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'pi-sessions');
    await writeSession({
      root,
      harness: 'pi',
      name: '2026-11-29T21-38-00-000Z_no-usage.jsonl',
      entries: [{ type: 'message', id: 'msg-1', timestamp: '2026-11-29T21:39:00.000Z', message: { role: 'user' } }],
    });

    const model = await evidence({
      children: [
        createBead({
          id: 'agnt-ctx-code',
          labels: ['stage:code'],
          updated_at: '2026-11-29T21:50:00.000Z',
          notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z' }),
        }),
      ],
      argv: ['--pi-sessions', root],
    });

    const session = model.evidence.cost.sessions[0];
    assert.equal(session.usageLines, 0);
    assert.equal(session.billedTokens, null);
    assert.equal(session.peakContext, null);
    assert.equal(session.usd, null);
    assert.match(session.reason ?? '', /billedTokens: no entry in the window carried usage/);
    assert.equal(session.startedAt, '2026-11-29T21:39:00.000Z');
    assert.equal(session.endedAt, '2026-11-29T21:39:00.000Z');
    assert.equal(session.durationMs, 0);
    assert.equal(model.evidence.cost.stages[0].billedTokens, null);
    assert.equal(model.evidence.cost.stages[0].usd, null);
  });

  it('says an attributed session carried no value, not that no session is attributed to the feature', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'pi-sessions');
    await writeSession({
      root,
      harness: 'pi',
      name: '2026-11-29T21-38-00-000Z_no-usage.jsonl',
      entries: [{ type: 'message', id: 'msg-1', timestamp: '2026-11-29T21:39:00.000Z', message: { role: 'user' } }],
    });

    const model = await evidence({
      children: [
        createBead({
          id: 'agnt-ctx-code',
          labels: ['stage:code'],
          updated_at: '2026-11-29T21:50:00.000Z',
          notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z' }),
        }),
      ],
      argv: ['--pi-sessions', root],
    });

    assert.equal(model.evidence.totals.sessions, 1);
    assert.equal(
      model.evidence.totals.reason,
      'billedTokens: no attributed session carried a value; peakContext: no attributed session carried a value; usd: no attributed session carried a value',
    );
  });

  it('counts only the entries inside the window, not the rest of the transcript or the store', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'pi-sessions');
    await writeSession({
      root,
      harness: 'pi',
      name: '2026-11-29T21-38-00-000Z_in-window.jsonl',
      entries: [
        usageEntry({ at: '2026-11-29T21:39:00.000Z', input: 100, output: 10, totalTokens: 5000, costTotal: 0.5 }),
        usageEntry({ at: '2026-11-29T22:30:00.000Z', input: 900, output: 90, totalTokens: 9000, costTotal: 9 }),
      ],
    });
    await writeSession({
      root,
      harness: 'pi',
      name: '2026-11-29T23-30-00-000Z_other-work.jsonl',
      entries: [usageEntry({ at: '2026-11-29T23:31:00.000Z', input: 700, output: 70, totalTokens: 7000, costTotal: 7 })],
    });

    const model = await evidence({
      children: [
        createBead({
          id: 'agnt-ctx-code',
          labels: ['stage:code'],
          updated_at: '2026-11-29T21:50:00.000Z',
          notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z' }),
        }),
      ],
      argv: ['--pi-sessions', root],
    });

    assert.equal(model.evidence.cost.sessions.length, 1);
    assert.equal(model.evidence.totals.sessions, 1);
    assert.equal(model.evidence.totals.billedTokens, 110);
    assert.equal(model.evidence.totals.peakContext, 5000);
  });

  it('sums the usage fields an entry carries and leaves the measures it cannot compute null', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'pi-sessions');
    await writeSession({
      root,
      harness: 'pi',
      name: '2026-11-29T21-38-00-000Z_partial.jsonl',
      entries: [usageEntry({ at: '2026-11-29T21:39:00.000Z', input: 100 })],
    });

    const model = await evidence({
      children: [
        createBead({
          id: 'agnt-ctx-code',
          labels: ['stage:code'],
          updated_at: '2026-11-29T21:50:00.000Z',
          notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z' }),
        }),
      ],
      argv: ['--pi-sessions', root],
    });

    const session = model.evidence.cost.sessions[0];
    assert.equal(session.billedTokens, 100);
    assert.equal(session.usageLines, 1);
    assert.equal(session.peakContext, null);
    assert.equal(session.usd, null);
    assert.match(session.reason ?? '', /peakContext: .*totalTokens/);
    assert.match(session.reason ?? '', /usd: .*cost\.total/);
  });

  it('leaves billed tokens null, never 0, for a usage line that carries none of the billed fields', async () => {
    const workspace = await tempRoot.createWorkspace();
    const root = join(workspace, 'pi-sessions');
    await writeSession({
      root,
      harness: 'pi',
      name: '2026-11-29T21-38-00-000Z_foreign-usage.jsonl',
      entries: [usageEntry({ at: '2026-11-29T21:39:00.000Z', totalTokens: 5000, costTotal: 0.5 })],
    });

    const model = await evidence({
      children: [
        createBead({
          id: 'agnt-ctx-code',
          labels: ['stage:code'],
          updated_at: '2026-11-29T21:50:00.000Z',
          notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z' }),
        }),
      ],
      argv: ['--pi-sessions', root],
    });

    const session = model.evidence.cost.sessions[0];
    assert.equal(session.usageLines, 1);
    assert.equal(session.billedTokens, null);
    assert.equal(session.peakContext, 5000);
    assert.equal(session.usd, 0.5);
    assert.match(session.reason ?? '', /billedTokens: usage carried none of input, output, cacheRead, cacheWrite or reasoning/);
  });
});

// ─── Session store configuration ─────────────────────────────────────────────

describe('session store configuration', () => {
  it('takes the root from the flag, then the environment, then the layout under the home it is given', () => {
    assert.equal(
      sessionRoot({ harness: 'pi', home: '/home/someone', env: { [PI_SESSION_ENV]: '/from/env' }, override: '/from/flag' }),
      '/from/flag',
    );
    assert.equal(sessionRoot({ harness: 'pi', home: '/home/someone', env: { [PI_SESSION_ENV]: '/from/env' } }), '/from/env');
    assert.equal(sessionRoot({ harness: 'pi', home: '/home/someone' }), '/home/someone/.pi/agent/sessions');
    assert.equal(sessionRoot({ harness: 'claude', home: '/home/someone' }), '/home/someone/.claude/projects');
  });

  it('resolves both stores from the home it is given, never from a home path in the script', async () => {
    const workspace = await tempRoot.createWorkspace();
    const home = join(workspace, 'home');
    const piFile = await writeSession({
      root: sessionRoot({ harness: 'pi', home }),
      harness: 'pi',
      name: '2026-11-29T21-38-00-000Z_session-1.jsonl',
    });
    const claudeFile = await writeSession({
      root: sessionRoot({ harness: 'claude', home }),
      harness: 'claude',
      name: 'b1d5e5c0.jsonl',
      startedAt: '2026-11-29T21:39:00.000Z',
    });

    const model = await evidence({
      feature: createFeature({ notes: dispatchRecord({ at: '2026-11-29T21:37:00.000Z', kind: 'decompose' }) }),
      home,
    });

    assert.deepEqual(
      model.evidence.sessions.map((session) => [session.harness, session.path, session.startedAt]),
      [
        ['claude', claudeFile, '2026-11-29T21:39:00.000Z'],
        ['pi', piFile, '2026-11-29T21:38:00.000Z'],
      ],
    );
    assert.equal(model.evidence.sessions[0].bead, FEATURE_ID);
    assert.equal(model.evidence.sessions[0].kind, 'decompose');
  });
});

// ─── The gate ────────────────────────────────────────────────────────────────

describe('gate', () => {
  it('owes a retro when a rejection left a defect label and a fix round repaired it', async () => {
    const fix = createBead({ id: 'agnt-ctx-fix', title: '[x] Fix (round 1)', labels: ['stage:fix'] });
    const fresh = createBead({
      id: 'agnt-ctx-code-2',
      title: '[x] Code (re-run 1)',
      labels: ['stage:code'],
      dependencies: [{ issue_id: 'agnt-ctx-code-2', depends_on_id: 'agnt-ctx-fix', type: 'blocks' }],
    });
    const rejected = createBead({ id: 'agnt-ctx-review', title: 'Review', labels: ['stage:review', 'defect:test-unproven'] });

    const model = await evidence({ children: [fix, fresh, rejected] });

    assert.equal(model.evidence.gate.verdict, 'owed');
    assert.deepEqual(model.evidence.defects, [{ class: 'test-unproven', bead: 'agnt-ctx-review' }]);
    assert.deepEqual(model.evidence.fixRounds, [{ id: 'agnt-ctx-fix', repaired: 'code' }]);
    assert.equal(signal(model.evidence, 'defect-labels').detail, '1 defect label: test-unproven on agnt-ctx-review');
    assert.equal(signal(model.evidence, 'fix-rounds').detail, '1 fix round: agnt-ctx-fix repaired code');
  });

  it('owes a retro when a stage recorded a blocked outcome or was dispatched twice', async () => {
    const blocked = createBead({
      id: 'agnt-ctx-verify',
      title: 'Verify',
      labels: ['stage:verify'],
      status: 'in_progress',
      notes: '[2026-11-29T21:40:00.000Z] [verify] trail:aa\nOutcome: blocked\nEvidence: 3 tests failed',
    });
    const twice = createBead({
      id: 'agnt-ctx-code',
      labels: ['stage:code'],
      notes: [
        dispatchRecord({ at: '2026-11-29T21:00:00.000Z' }),
        dispatchRecord({ at: '2026-11-29T21:30:00.000Z' }),
      ].join('\n'),
    });

    const model = await evidence({ children: [blocked, twice] });

    assert.equal(model.evidence.gate.verdict, 'owed');
    assert.deepEqual(model.evidence.blocked, [
      { bead: 'agnt-ctx-verify', stage: 'verify', why: 'trail recorded Outcome: blocked' },
    ]);
    assert.deepEqual(model.evidence.redispatched, [
      { bead: 'agnt-ctx-code', stage: 'code', dispatches: 2, why: '2 dispatch records on one chore' },
    ]);
    assert.equal(signal(model.evidence, 'blocked-stages').fired, true);
    assert.equal(signal(model.evidence, 're-dispatched-stages').fired, true);
  });

  it('owes a retro when a child bead is blocked and its trail recorded no blocked outcome', async () => {
    const halted = createBead({
      id: 'agnt-ctx-verify',
      title: 'Verify',
      labels: ['stage:verify'],
      status: 'blocked',
      notes: '[2026-11-29T21:40:00.000Z] [verify] trail:aa\nOutcome: partial\nEvidence: 2 of 3 tests pass',
    });

    const model = await evidence({ children: [halted] });

    assert.equal(model.evidence.gate.verdict, 'owed');
    assert.deepEqual(model.evidence.blocked, [
      { bead: 'agnt-ctx-verify', stage: 'verify', why: 'bead status is blocked' },
    ]);
    assert.equal(signal(model.evidence, 'blocked-stages').fired, true);
    assert.equal(
      signal(model.evidence, 'blocked-stages').detail,
      '1 blocked stage: verify (agnt-ctx-verify: bead status is blocked)',
    );
  });

  it('owes a retro when a title marks a re-run and the chore carries one dispatch record', async () => {
    const reRun = createBead({
      id: 'agnt-ctx-review-2',
      title: '[agnt-ctx-h2t8] Review (re-run 2)',
      labels: ['stage:review'],
      notes: dispatchRecord({ at: '2026-11-29T21:40:00.000Z' }),
    });

    const model = await evidence({ children: [reRun] });

    assert.equal(model.evidence.gate.verdict, 'owed');
    assert.deepEqual(model.evidence.redispatched, [
      {
        bead: 'agnt-ctx-review-2',
        stage: 'review',
        dispatches: 1,
        why: 'title marks a fresh instance of an earlier stage',
      },
    ]);
    assert.equal(signal(model.evidence, 're-dispatched-stages').fired, true);
    assert.equal(
      signal(model.evidence, 're-dispatched-stages').detail,
      '1 re-dispatched stage: review (agnt-ctx-review-2: title marks a fresh instance of an earlier stage)',
    );
  });

  it('names no stage as blocked once a later checkpoint records another outcome', async () => {
    const resumed = createBead({
      id: 'agnt-ctx-verify',
      labels: ['stage:verify'],
      notes: [
        '[2026-11-29T21:40:00.000Z] [verify] trail:aa',
        'Outcome: blocked',
        '[2026-11-29T22:10:00.000Z] [verify] trail:bb',
        'Outcome: done',
      ].join('\n'),
    });

    const model = await evidence({ children: [resumed] });

    assert.deepEqual(model.evidence.blocked, []);
  });

  it('cleans a feature with no rejection, no fix round, no block and one dispatch per stage', async () => {
    const model = await evidence({
      feature: createFeature({ status: 'closed' }),
      children: [
        createBead({ id: 'agnt-ctx-code', labels: ['stage:code'], notes: dispatchRecord({ at: '2026-11-29T21:00:00.000Z' }) }),
        createBead({
          id: 'agnt-ctx-verify',
          labels: ['stage:verify'],
          notes: dispatchRecord({ at: '2026-11-29T21:20:00.000Z' }),
        }),
      ],
    });

    assert.equal(model.evidence.gate.verdict, 'clean');
    assert.deepEqual(
      model.evidence.gate.signals.map((entry) => [entry.name, entry.fired]),
      [
        ['defect-labels', false],
        ['fix-rounds', false],
        ['blocked-stages', false],
        ['re-dispatched-stages', false],
      ],
    );
    for (const entry of model.evidence.gate.signals) {
      assert.notEqual(entry.detail, '', `${entry.name} said nothing about what it checked`);
    }
  });
});

// ─── Failures ────────────────────────────────────────────────────────────────

describe('failures', () => {
  it('exits non-zero for a bead that cannot be read', async () => {
    /** @type {Runner} */
    const bd = async () => {
      throw new EvidenceError('no issues found matching the provided IDs', { step: 'bd show' });
    };

    assert.equal(await main([FEATURE_ID], { bd, env: {}, home: '/home/someone' }), 1);
  });

  it('refuses an id that is a stage chore rather than a bead that owns a pipeline', async () => {
    const tracker = createTracker({ feature: createBead({ id: FEATURE_ID, labels: ['stage:code'] }) });

    await assert.rejects(
      runCli([FEATURE_ID], { bd: tracker.runner, env: {}, home: '/home/someone' }),
      (error) => {
        assert.ok(error instanceof UsageError);
        assert.match(error.message, /not a feature-shaped bead \(a chore\)/);
        return true;
      },
    );
    assert.equal(await main([FEATURE_ID], { bd: tracker.runner, env: {}, home: '/home/someone' }), 2);
  });

  it('reports a bead read that printed an error body instead of beads', () => {
    assert.throws(
      () => parseBeads('{"error":"no issues found matching the provided IDs"}', 'show'),
      (error) => {
        assert.ok(error instanceof EvidenceError);
        assert.equal(error.message, 'no issues found matching the provided IDs');
        return true;
      },
    );
  });

  it('rejects arguments it cannot use rather than reading a default store', async () => {
    await assert.rejects(runCli([], { env: {} }), UsageError);
    await assert.rejects(runCli([FEATURE_ID, '--harness', 'nope'], { env: {} }), UsageError);
    await assert.rejects(runCli([FEATURE_ID, '--pi-sessions'], { env: {} }), UsageError);
  });
});

// ─── Parsing helpers ────────────────────────────────────────────────────────

describe('parsing', () => {
  it('reads every dispatch record a trail carries', () => {
    const dispatches = parseDispatches(
      [
        '[2026-11-29T21:00:00.000Z] dispatched: kind=stage worker=worker-1; cwd=/work/a; session=none',
        'Outcome: partial',
        '[2026-11-29T21:30:00.000Z] dispatched: kind=expand worker=worker-2; cwd=/work/b; session=abc.jsonl',
      ].join('\n'),
    );

    assert.deepEqual(dispatches, [
      { at: '2026-11-29T21:00:00.000Z', kind: 'stage', worker: 'worker-1', cwd: '/work/a', session: 'none' },
      { at: '2026-11-29T21:30:00.000Z', kind: 'expand', worker: 'worker-2', cwd: '/work/b', session: 'abc.jsonl' },
    ]);
  });

  it('reads the start time a pi session file name carries', () => {
    assert.equal(parseSessionStart('2026-11-29T21-38-00-123Z_abc.jsonl'), '2026-11-29T21:38:00.123Z');
    assert.equal(parseSessionStart('b1d5e5c0.jsonl'), null);
  });

  it('names both session stores in the usage text', async () => {
    const { output } = await runCli(['--help'], { env: {} });

    assert.match(output, new RegExp(PI_SESSION_ENV));
    assert.match(output, new RegExp(CLAUDE_SESSION_ENV));
  });
});

// ─── The CLI path ────────────────────────────────────────────────────────────

describe('cli', () => {
  it('prints the evidence object and exits 0', async () => {
    const workspace = await tempRoot.createWorkspace();
    const bdBin = join(workspace, 'fake-bd');
    await writeFile(
      bdBin,
      [
        '#!/usr/bin/env node',
        `const feature = ${JSON.stringify([createFeature({ status: 'closed' })])};`,
        "process.stdout.write(JSON.stringify(process.argv[2] === 'show' ? feature : []));",
      ].join('\n'),
      { mode: 0o755 },
    );

    const result = await execFileAsync(
      process.execPath,
      [SCRIPT, FEATURE_ID, '--bd', bdBin, '--harness', 'pi', '--pi-sessions', join(workspace, 'sessions')],
      { cwd: workspace },
    );

    const printed = JSON.parse(result.stdout);
    assert.equal(printed.feature.id, FEATURE_ID);
    assert.equal(printed.gate.verdict, 'clean');
    assert.equal(printed.transcripts, false);
  });

  it('exits 1 with the command that failed when the tracker does not exist', async () => {
    await assert.rejects(
      execFileAsync(process.execPath, [SCRIPT, FEATURE_ID, '--bd', join(testDir, 'no-such-bd')], { cwd: testDir }),
      (error) => {
        const failure = /** @type {{ code?: number, stderr?: string }} */ (/** @type {unknown} */ (error));
        assert.equal(failure.code, 1);
        assert.match(failure.stderr ?? '', /no-such-bd/);
        assert.match(failure.stderr ?? '', /failed:/);
        return true;
      },
    );
  });
});

// ─── Gate construction ──────────────────────────────────────────────────────

describe('buildEvidence', () => {
  it('counts a fix round as unattributed when no fresh instance waits on it', () => {
    const model = buildEvidence({
      feature: createFeature({ status: 'closed' }),
      children: [createBead({ id: 'agnt-ctx-fix', labels: ['stage:fix'] })],
      sessions: [],
    });

    assert.deepEqual(model.fixRounds, [{ id: 'agnt-ctx-fix', repaired: null }]);
    assert.equal(model.gate.verdict, 'owed');
  });
});
