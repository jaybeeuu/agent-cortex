// @ts-check
// Resolve the evidence a retrospective may read for one feature bead, and print it as one
// JSON object: the session transcripts to read with their time ranges, the children with
// their stages and statuses, the `defect:*` labels, the `stage:fix` children, the blocked or
// re-dispatched stages, and the gate verdict. It never summarises, never calls a model and
// never touches the network — deciding what a retro is owed and what it may read is the whole
// job here.
//
// Two tracker reads, both read-only:
//
//   bd show <id> --json --readonly        the feature bead, with its own trail
//   bd children <id> --json --readonly    every child, with stage labels, status and trail
//
// Sessions are located from the dispatch record ralph writes on a bead (`ralph` REFERENCE.md,
// "State: the dispatch set"):
//
//   [<ISO-timestamp>] dispatched: kind=<stage|decompose|expand> worker=<agent-id>; cwd=<path>; session=<reference>
//
// The dispatch says *where* the worker ran and *when*, so the session store is read for that
// cwd and that window. Both stores are configuration, never a hardcoded home path: the CLI
// flag, then the environment variable, then the harness's own known layout under the user's
// home directory. A feature with no dispatch record therefore reports no transcripts rather
// than guessing at files.
//
// Run:
//
//   node evidence.mjs <feature-id> [--cwd <dir>] [--bd <path>] [--harness pi|claude|both] \
//     [--pi-sessions <dir>] [--claude-sessions <dir>]
//
// What it prints, schemaVersion 1:
//
//   { schemaVersion, feature: { id, title, status },
//     transcripts, sessions: [{ path, harness, bead, worker, kind, startedAt, from, to }],
//     children: [{ id, title, stage, status }],
//     defects: [{ class, bead }],
//     fixRounds: [{ id, repaired }],
//     blocked: [{ bead, stage, why }],
//     redispatched: [{ bead, stage, dispatches, why }],
//     gate: { verdict: 'owed' | 'clean', signals: [{ name, fired, detail }] } }
//
// `transcripts` is false exactly when `sessions` is empty. `from` and `to` bound the stretch to
// read inside that one file: the dispatch instant and the owning bead's newest write, clamped
// forward to the file's own start — the time a pi file's name carries, or the timestamp on a
// claude transcript's first line, because Claude Code appends to the file while the session runs
// and its modification time is therefore the session's end. `stage` is null where a bead carries
// no `stage:*` label.
// `repaired` is the stage a fix round repaired, and null when no fresh instance waits on it.

import { execFile } from 'node:child_process';
import { open, readdir, stat } from 'node:fs/promises';
import { homedir as homeDirectory } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// ─── Contract ─────────────────────────────────────────────────────────────────

/** Schema version of the evidence object this script prints. */
export const SCHEMA_VERSION = 1;

/** Every defect label starts with this prefix; the class is the rest of the label. */
export const DEFECT_PREFIX = 'defect:';

/** Every stage chore carries its stage as a label of this shape. */
export const STAGE_PREFIX = 'stage:';

/** The fix chore label, and the stage label that names no stage of its own. */
export const STAGE_FIX = 'fix';

/** The gate signals, in the order they are printed. The gate fires on any one of them. */
export const SIGNALS = /** @type {const} */ (['defect-labels', 'fix-rounds', 'blocked-stages', 're-dispatched-stages']);

/**
 * The four signals, in a sentence a report can carry. Exported so the skill and this script
 * name the same four things.
 * @type {Readonly<Record<string, string>>}
 */
export const SIGNAL_MEANINGS = {
  'defect-labels': 'a review rejected a stage, so a `defect:<class>` label was applied',
  'fix-rounds': 'a rejected stage was repaired by a `stage:fix` chore and a fresh instance',
  'blocked-stages': 'a stage recorded a blocked outcome, or its bead is blocked now',
  're-dispatched-stages': 'a stage chore was dispatched more than once, or re-run as a fresh instance',
};

/**
 * Bead types that own a pipeline. A `chore` is one stage *of* a pipeline and its parent owns
 * the evidence, so a chore id is refused; a `decision` bead carries no pipeline at all.
 * @type {ReadonlySet<string>}
 */
export const PIPELINE_TYPES = new Set(['epic', 'feature', 'task', 'bug', 'story', 'spike', 'milestone']);

/** The harnesses whose session stores this script knows. */
export const HARNESSES = /** @type {const} */ (['pi', 'claude']);

/** Environment overrides for the two session stores. */
export const PI_SESSION_ENV = 'AGENT_CORTEX_PI_SESSIONS';
export const CLAUDE_SESSION_ENV = 'AGENT_CORTEX_CLAUDE_SESSIONS';

/**
 * How each harness lays its session store out: which environment variable overrides the
 * default, which segments under the user's home the store sits in, and whether a session
 * file's name carries its start time.
 * @type {Readonly<Record<Harness, { env: string, segments: readonly string[], nameTimestamp: boolean }>>}
 */
const LAYOUTS = {
  pi: { env: PI_SESSION_ENV, segments: ['.pi', 'agent', 'sessions'], nameTimestamp: true },
  claude: { env: CLAUDE_SESSION_ENV, segments: ['.claude', 'projects'], nameTimestamp: false },
};

/** The dispatch record a ralph worker writes as one trail entry. */
const DISPATCH_RECORD = /^\[([^\]]+)\]\s+dispatched:\s+kind=(\S+)\s+worker=([^;]+);\s+cwd=([^;]+);\s+session=(.*)$/;

/** The `Outcome:` line the trail-entry script writes into every checkpoint. */
const OUTCOME_LINE = /^Outcome:\s*(\S+)\s*$/gm;

/** The title a fresh stage instance carries. */
const RE_RUN_TITLE = /\(re-run \d+\)/;

/** The start time a pi session file name carries: `2026-11-29T21-37-54-123Z_<uuid>.jsonl`. */
const PI_NAME_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/;

/** A usage mistake: the caller asked for something malformed. Exit code 2. */
export class UsageError extends Error {}

/** A read that failed for good: the bead is unreadable, or a tracker call broke. Exit code 1. */
export class EvidenceError extends Error {
  /** @param {string} message @param {{ step?: string }} [detail] */
  constructor(message, { step } = {}) {
    super(message);
    this.name = 'EvidenceError';
    this.step = step ?? 'evidence';
  }
}

// ─── Types ────────────────────────────────────────────────────────────────────

/** A child-process call that returns stdout. @typedef {(args: string[]) => Promise<string>} Runner */

/** @typedef {'pi' | 'claude'} Harness */

/** One dependency edge, as `bd children <id> --json` prints it. An edge names the bead that
 * carries it and the bead it waits for; `bd show <id> --json` prints a different shape (a
 * populated bead under `dependencies`), which this module never reads.
 * @typedef {object} Dependency
 * @property {string} issue_id
 * @property {string} depends_on_id
 * @property {string} type
 */

/** One bead, with only the fields this script reads.
 * @typedef {object} Bead
 * @property {string} id
 * @property {string} [title]
 * @property {string} [status]
 * @property {string} [issue_type]
 * @property {string} [notes]
 * @property {string} [updated_at]
 * @property {string[]} [labels]
 * @property {Dependency[]} [dependencies]
 */

/** One `dispatched:` record from a bead's trail.
 * @typedef {object} Dispatch
 * @property {string} at
 * @property {string} kind
 * @property {string} worker
 * @property {string} cwd
 * @property {string} session
 */

/** One session file the retro may read.
 * @typedef {object} Session
 * @property {string} path
 * @property {Harness} harness
 * @property {string} bead
 * @property {string} worker
 * @property {string} kind
 * @property {string} startedAt
 * @property {string} from
 * @property {string} to
 */

/** One child, as the evidence object prints it.
 * @typedef {object} ChildEvidence
 * @property {string} id
 * @property {string} title
 * @property {string | null} stage
 * @property {string} status
 */

/** One gate signal, with what it checked and what it found.
 * @typedef {object} Signal
 * @property {string} name
 * @property {boolean} fired
 * @property {string} detail
 */

/** The whole evidence object.
 * @typedef {object} Evidence
 * @property {number} schemaVersion
 * @property {{ id: string, title: string, status: string }} feature
 * @property {boolean} transcripts
 * @property {Session[]} sessions
 * @property {ChildEvidence[]} children
 * @property {{ class: string, bead: string }[]} defects
 * @property {{ id: string, repaired: string | null }[]} fixRounds
 * @property {{ bead: string, stage: string | null, why: string }[]} blocked
 * @property {{ bead: string, stage: string | null, dispatches: number, why: string }[]} redispatched
 * @property {{ verdict: 'owed' | 'clean', signals: Signal[] }} gate
 */

/** Options the CLI resolves from argv and the environment.
 * @typedef {object} Options
 * @property {string} beadId
 * @property {string} cwd
 * @property {string} bdBin
 * @property {Harness[]} harnesses
 * @property {string | null} piSessions
 * @property {string | null} claudeSessions
 * @property {boolean} help
 */

// ─── Arguments ────────────────────────────────────────────────────────────────

/**
 * Parse argv into options. Unknown flags are usage errors, not ignored, so a typo fails the
 * run rather than silently reading a default store.
 * @param {string[]} argv
 * @param {{ env?: Record<string, string | undefined>, cwd?: string }} [context]
 * @returns {Options}
 */
export function parseArgs(argv, { env = {}, cwd = process.cwd() } = {}) {
  /** @type {string[]} */
  const positional = [];
  /** @type {Options} */
  const options = {
    beadId: '',
    cwd,
    bdBin: env.BD_PATH ?? 'bd',
    harnesses: [...HARNESSES],
    piSessions: null,
    claudeSessions: null,
    help: false,
  };

  /** Flags that take a value. @type {Record<string, (value: string) => void>} */
  const valued = {
    '--cwd': (value) => {
      options.cwd = value;
    },
    '--bd': (value) => {
      options.bdBin = value;
    },
    '--harness': (value) => {
      if (value === 'both') {
        options.harnesses = [...HARNESSES];
        return;
      }
      if (!isHarness(value)) throw new UsageError(`--harness must be pi, claude or both (got ${JSON.stringify(value)})`);
      options.harnesses = [value];
    },
    '--pi-sessions': (value) => {
      options.piSessions = value;
    },
    '--claude-sessions': (value) => {
      options.claudeSessions = value;
    },
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    const reader = valued[arg];
    if (reader !== undefined) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) throw new UsageError(`${arg} needs a value`);
      if (value.trim() === '') throw new UsageError(`${arg} must not be empty`);
      reader(value);
      index += 1;
      continue;
    }
    if (arg.startsWith('-')) throw new UsageError(`unknown flag ${JSON.stringify(arg)}`);
    positional.push(arg);
  }

  if (options.help) return options;
  if (positional.length !== 1) {
    throw new UsageError(`exactly one feature id is required (got ${positional.length})`);
  }
  options.beadId = /** @type {string} */ (positional[0]).trim();
  if (options.beadId === '') throw new UsageError('the feature id must not be empty');
  return options;
}

/**
 * @param {string} value
 * @returns {value is Harness}
 */
export function isHarness(value) {
  return value === 'pi' || value === 'claude';
}

// ─── Trail parsing ────────────────────────────────────────────────────────────

/**
 * Every `dispatched:` record a bead's notes carry, oldest first. A worker writes one record
 * per dispatch, so two records on one bead mean the stage was dispatched twice.
 * @param {string | undefined} notes
 * @returns {Dispatch[]}
 */
export function parseDispatches(notes) {
  if (typeof notes !== 'string') return [];
  /** @type {Dispatch[]} */
  const out = [];
  for (const raw of notes.split('\n')) {
    const line = raw.trim();
    if (!line.startsWith('[')) continue;
    const match = DISPATCH_RECORD.exec(line);
    if (match === null) continue;
    const [, at, kind, worker, cwd, session] = match;
    out.push({
      at: /** @type {string} */ (at).trim(),
      kind: /** @type {string} */ (kind).trim(),
      worker: /** @type {string} */ (worker).trim(),
      cwd: /** @type {string} */ (cwd).trim(),
      session: /** @type {string} */ (session).trim(),
    });
  }
  return out;
}

/**
 * The outcome line of the newest checkpoint in a bead's trail, or null when the bead carries
 * none. The newest wins: a stage blocked and then resumed records a later outcome.
 * @param {string | undefined} notes
 * @returns {string | null}
 */
export function lastOutcome(notes) {
  if (typeof notes !== 'string') return null;
  const matches = [...notes.matchAll(OUTCOME_LINE)];
  const last = matches.at(-1);
  return last === undefined ? null : /** @type {string} */ (last[1]);
}

/**
 * The stage a bead belongs to, read from its `stage:<name>` label. A `stage:fix` label names
 * a repair, not a stage, so it is not one.
 * @param {Bead} bead
 * @returns {string | null}
 */
export function stageOf(bead) {
  for (const label of bead.labels ?? []) {
    if (!label.startsWith(STAGE_PREFIX)) continue;
    const name = label.slice(STAGE_PREFIX.length);
    if (name === STAGE_FIX) continue;
    return name;
  }
  return null;
}

/**
 * The defect classes a bead carries, from its `defect:<class>` labels.
 * @param {Bead} bead
 * @returns {string[]}
 */
export function defectClassesOf(bead) {
  return (bead.labels ?? [])
    .filter((label) => label.startsWith(DEFECT_PREFIX))
    .map((label) => label.slice(DEFECT_PREFIX.length));
}

// ─── Session stores ───────────────────────────────────────────────────────────

/**
 * The configured root of one harness's session store: the CLI flag, then the environment
 * variable, then the harness's own known layout under the user's home directory. No home
 * path is ever written into this file.
 * @param {object} input
 * @param {Harness} input.harness
 * @param {string} input.home
 * @param {Record<string, string | undefined>} [input.env]
 * @param {string | null} [input.override]
 * @returns {string}
 */
export function sessionRoot({ harness, home, env = {}, override = null }) {
  if (override !== null && override.trim() !== '') return override;
  const layout = LAYOUTS[harness];
  const configured = env[layout.env];
  if (configured !== undefined && configured.trim() !== '') return configured;
  return join(home, ...layout.segments);
}

/** The slug length at which Claude Code stops trusting a munged cwd and appends a hash. */
const CLAUDE_SLUG_LIMIT = 200;

/**
 * The 32-bit string hash Claude Code appends to a truncated project directory name, printed in
 * base 36. Reproduced because the hash is part of the directory name: a slug that truncates
 * without it names a directory that does not exist.
 * @param {string} value
 * @returns {string}
 */
function stringHash(value) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) hash = ((hash << 5) - hash + value.charCodeAt(index)) | 0;
  return Math.abs(hash).toString(36);
}

/**
 * The directory one harness files a cwd's sessions under. pi wraps the path in `--`, keeping
 * every character but the separators and the `:` of a Windows drive; claude munges every
 * character that is not a letter or digit to `-`, and appends a hash once the name passes 200
 * characters. Both are what the harness itself writes, so a resolved directory is one that
 * exists when the sessions do.
 * @param {object} input
 * @param {Harness} input.harness
 * @param {string} input.root
 * @param {string} input.cwd
 * @returns {string}
 */
export function cwdDirectory({ harness, root, cwd }) {
  if (harness === 'claude') {
    const slug = cwd.replace(/[^a-zA-Z0-9]/g, '-');
    return join(root, slug.length <= CLAUDE_SLUG_LIMIT ? slug : `${slug.slice(0, CLAUDE_SLUG_LIMIT)}-${stringHash(cwd)}`);
  }
  const normalised = cwd.replaceAll('\\', '/').replace(/^\/+/, '').replace(/\/+$/, '');
  return join(root, `--${normalised.replaceAll('/', '-').replaceAll(':', '-')}--`);
}

/**
 * The start time a session file name carries, if it carries one.
 * @param {string} name
 * @returns {string | null}
 */
export function parseSessionStart(name) {
  const match = PI_NAME_TIME.exec(name);
  if (match === null) return null;
  const [, year, month, day, hour, minute, second, milli] = match;
  return `${year}-${month}-${day}T${hour}:${minute}:${second}.${milli}Z`;
}

/**
 * The files in one session directory, or nothing when the directory does not exist. A missing
 * directory is the ordinary case — a cwd whose workers never ran — not a failure.
 * @param {string} directory
 * @returns {Promise<string[]>}
 */
async function sessionFiles(directory) {
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl'))
      .map((entry) => join(directory, entry.name))
      .sort();
  } catch {
    return [];
  }
}

/** How much of a session file is read to reach its first line. One JSON record is shorter. */
const FIRST_LINE_LIMIT = 64 * 1024;

/**
 * The first line of a session file, trimmed, or null when the file cannot be read.
 * @param {string} path
 * @returns {Promise<string | null>}
 */
async function firstLine(path) {
  let handle;
  try {
    handle = await open(path, 'r');
    const buffer = Buffer.alloc(FIRST_LINE_LIMIT);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const head = buffer.subarray(0, bytesRead);
    const newline = head.indexOf(0x0a);
    return head.subarray(0, newline === -1 ? head.length : newline).toString('utf8').trim();
  } catch {
    return null;
  } finally {
    if (handle !== undefined) await handle.close();
  }
}

/**
 * The start time a claude transcript carries on its first line. Claude Code appends to the file
 * while the session runs, so the file's modification time is the session's *end*; the first
 * record it holds carries the earliest timestamp it recorded.
 * @param {string} path
 * @returns {Promise<string | null>}
 */
async function transcriptStartedAt(path) {
  const line = await firstLine(path);
  if (line === null || line === '') return null;
  /** @type {unknown} */
  let record;
  try {
    record = JSON.parse(line);
  } catch {
    return null;
  }
  if (record === null || typeof record !== 'object') return null;
  const timestamp = /** @type {{ timestamp?: unknown }} */ (record).timestamp;
  if (typeof timestamp !== 'string') return null;
  const at = Date.parse(timestamp);
  return Number.isNaN(at) ? null : new Date(at).toISOString();
}

/**
 * When a session file started: the time its name carries on pi, the timestamp its first record
 * carries on claude, and the file's own modification time when neither can be read.
 * @param {object} input
 * @param {string} input.path
 * @param {Harness} input.harness
 * @returns {Promise<string | null>}
 */
async function startedAt({ path, harness }) {
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (LAYOUTS[harness].nameTimestamp) return parseSessionStart(name);
  const carried = await transcriptStartedAt(path);
  if (carried !== null) return carried;
  try {
    return (await stat(path)).mtime.toISOString();
  } catch {
    return null;
  }
}

/**
 * Every session one dispatch record points at. A named session reference wins outright; with
 * no reference, the cwd directory is read for files that started inside the dispatch window.
 * @param {object} input
 * @param {Dispatch} input.dispatch
 * @param {string} input.beadId
 * @param {string} input.windowTo
 * @param {Harness[]} input.harnesses
 * @param {Record<Harness, string>} input.roots
 * @returns {Promise<Session[]>}
 */
async function sessionsFor({ dispatch, beadId, windowTo, harnesses, roots }) {
  const reference = dispatch.session === 'none' ? '' : dispatch.session;
  /** @type {Session[]} */
  const out = [];

  for (const harness of harnesses) {
    const directory = cwdDirectory({ harness, root: roots[harness], cwd: dispatch.cwd });
    for (const path of await sessionFiles(directory)) {
      const started = await startedAt({ path, harness });
      const at = started ?? dispatch.at;

      // Match the whole path, not the basename: a reference written as a path, as a basename, or
      // as a basename with its `.jsonl` suffix dropped all name the same file.
      const named = reference !== '' && path.includes(reference);
      const inWindow = reference === '' && at >= dispatch.at && at <= windowTo;
      if (!named && !inWindow) continue;

      out.push({
        path,
        harness,
        bead: beadId,
        worker: dispatch.worker,
        kind: dispatch.kind,
        startedAt: at,
        from: dispatch.at < at ? at : dispatch.at,
        to: windowTo < at ? at : windowTo,
      });
    }
  }

  return out;
}

/**
 * Every transcript the retro may read for one feature: walk the dispatch records on the
 * feature bead and on each child, and resolve each one against both session stores.
 * @param {object} input
 * @param {Bead} input.feature
 * @param {Bead[]} input.children
 * @param {Harness[]} input.harnesses
 * @param {Record<Harness, string>} input.roots
 * @returns {Promise<Session[]>}
 */
export async function resolveSessions({ feature, children, harnesses, roots }) {
  /** @type {Map<string, Session>} */
  const found = new Map();

  for (const bead of [feature, ...children]) {
    for (const dispatch of parseDispatches(bead.notes)) {
      const windowTo = bead.updated_at ?? dispatch.at;
      for (const session of await sessionsFor({
        dispatch,
        beadId: bead.id,
        windowTo,
        harnesses,
        roots,
      })) {
        if (!found.has(session.path)) found.set(session.path, session);
      }
    }
  }

  return [...found.values()].sort((left, right) => left.path.localeCompare(right.path));
}

// ─── Gate ─────────────────────────────────────────────────────────────────────

/**
 * Build the evidence object's evidence lists from the beads. Pure: every input is a bead this
 * script already read, so the gate is one expression over them.
 * @param {object} input
 * @param {Bead} input.feature
 * @param {Bead[]} input.children
 * @param {Session[]} input.sessions
 * @returns {Evidence}
 */
export function buildEvidence({ feature, children, sessions }) {
  const all = [feature, ...children];

  /** @type {{ class: string, bead: string }[]} */
  const defects = [];
  for (const bead of all) {
    for (const defectClass of defectClassesOf(bead)) defects.push({ class: defectClass, bead: bead.id });
  }

  const fixBeads = children.filter((child) => (child.labels ?? []).includes(`${STAGE_PREFIX}${STAGE_FIX}`));
  const fixRounds = fixBeads.map((fix) => ({
    id: fix.id,
    repaired: repairedStage({ fix, children }),
  }));

  /** @type {{ bead: string, stage: string | null, why: string }[]} */
  const blocked = [];
  for (const bead of children) {
    const stage = stageOf(bead);
    if (bead.status === 'blocked') {
      blocked.push({ bead: bead.id, stage, why: 'bead status is blocked' });
      continue;
    }
    const outcome = lastOutcome(bead.notes);
    if (outcome === 'blocked') blocked.push({ bead: bead.id, stage, why: 'trail recorded Outcome: blocked' });
  }

  /** @type {{ bead: string, stage: string | null, dispatches: number, why: string }[]} */
  const redispatched = [];
  for (const bead of children) {
    const dispatches = parseDispatches(bead.notes).length;
    const reRun = RE_RUN_TITLE.test(bead.title ?? '');
    if (dispatches > 1) {
      redispatched.push({
        bead: bead.id,
        stage: stageOf(bead),
        dispatches,
        why: `${dispatches} dispatch records on one chore`,
      });
    } else if (reRun) {
      redispatched.push({
        bead: bead.id,
        stage: stageOf(bead),
        dispatches,
        why: 'title marks a fresh instance of an earlier stage',
      });
    }
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    feature: { id: feature.id, title: feature.title ?? '', status: feature.status ?? 'unknown' },
    transcripts: sessions.length > 0,
    sessions,
    children: children.map((child) => ({
      id: child.id,
      title: child.title ?? '',
      stage: stageOf(child),
      status: child.status ?? 'unknown',
    })),
    defects,
    fixRounds,
    blocked,
    redispatched,
    gate: gateEvidence({ defects, fixRounds, blocked, redispatched }),
  };
}

/**
 * The stage a fix chore repaired: the fresh instance declares a `blocks` dependency on it.
 * A fix that no fresh instance depends on has no attribution, and says so.
 * @param {object} input
 * @param {Bead} input.fix
 * @param {Bead[]} input.children
 * @returns {string | null}
 */
export function repairedStage({ fix, children }) {
  for (const child of children) {
    if (child.id === fix.id) continue;
    const waits = (child.dependencies ?? []).some(
      (dependency) => dependency.depends_on_id === fix.id && dependency.type === 'blocks',
    );
    if (waits) return stageOf(child);
  }
  return null;
}

/**
 * The gate: `owed` when any signal fires, `clean` when none does. Every signal is printed with
 * what it checked and what it found, so a `clean` verdict names the four things that were
 * absent rather than asserting nothing was wrong.
 * @param {object} input
 * @param {{ class: string, bead: string }[]} input.defects
 * @param {{ id: string, repaired: string | null }[]} input.fixRounds
 * @param {{ bead: string, stage: string | null, why: string }[]} input.blocked
 * @param {{ bead: string, stage: string | null, dispatches: number, why: string }[]} input.redispatched
 * @returns {{ verdict: 'owed' | 'clean', signals: Signal[] }}
 */
export function gateEvidence({ defects, fixRounds, blocked, redispatched }) {
  const signals = [
    {
      name: SIGNALS[0],
      fired: defects.length > 0,
      detail:
        defects.length === 0
          ? 'no defect label on the feature or any child'
          : `${count(defects.length, 'defect label')}: ${defects
              .map((defect) => `${defect.class} on ${defect.bead}`)
              .join(', ')}`,
    },
    {
      name: SIGNALS[1],
      fired: fixRounds.length > 0,
      detail:
        fixRounds.length === 0
          ? 'no stage:fix chore'
          : `${count(fixRounds.length, 'fix round')}: ${fixRounds
              .map((fix) => `${fix.id} repaired ${fix.repaired ?? 'an unattributed stage'}`)
              .join(', ')}`,
    },
    {
      name: SIGNALS[2],
      fired: blocked.length > 0,
      detail:
        blocked.length === 0
          ? 'no stage recorded a blocked outcome and no child is blocked'
          : `${count(blocked.length, 'blocked stage')}: ${blocked
              .map((entry) => `${entry.stage ?? 'unlabelled'} (${entry.bead}: ${entry.why})`)
              .join(', ')}`,
    },
    {
      name: SIGNALS[3],
      fired: redispatched.length > 0,
      detail:
        redispatched.length === 0
          ? 'no stage chore was dispatched twice and no title marks a fresh instance'
          : `${count(redispatched.length, 're-dispatched stage')}: ${redispatched
              .map((entry) => `${entry.stage ?? 'unlabelled'} (${entry.bead}: ${entry.why})`)
              .join(', ')}`,
    },
  ];

  return { verdict: signals.some((signal) => signal.fired) ? 'owed' : 'clean', signals };
}

/**
 * @param {number} size
 * @param {string} noun
 * @returns {string}
 */
function count(size, noun) {
  return `${size} ${noun}${size === 1 ? '' : 's'}`;
}

// ─── Tracker reads ────────────────────────────────────────────────────────────

/**
 * The bin runner: argv arrays only, never a shell string, and a read that fails is reported
 * with the command that failed rather than a bare stack.
 * @param {string} bin
 * @param {string} cwd
 * @returns {Runner}
 */
export function makeRunner(bin, cwd) {
  return async (args) => {
    try {
      const { stdout } = await execFileAsync(bin, args, { cwd, maxBuffer: 64 * 1024 * 1024 });
      return stdout;
    } catch (error) {
      const failure = /** @type {{ stdout?: string, stderr?: string, code?: number | string }} */ (error);
      const message = readErrorBody(failure.stdout) ?? (failure.stderr ?? '').trim();
      throw new EvidenceError(`\`${bin} ${args.join(' ')}\` failed: ${message || 'no output'}`, {
        step: `bd ${args[0] ?? ''}`.trim(),
      });
    }
  };
}

/**
 * `bd show` prints one JSON object describing the failure and exits non-zero, so the message a
 * reader needs is in stdout, not stderr.
 * @param {string | undefined} stdout
 * @returns {string | null}
 */
function readErrorBody(stdout) {
  if (typeof stdout !== 'string' || stdout.trim() === '') return null;
  try {
    const parsed = /** @type {{ error?: unknown }} */ (JSON.parse(stdout));
    return typeof parsed.error === 'string' ? parsed.error : null;
  } catch {
    return null;
  }
}

/**
 * Parse what a `bd ... --json` call prints into beads. A JSON object instead of an array is a
 * failure body, and an empty array is a bead that does not exist: both are unreadable.
 * @param {string} stdout
 * @param {string} step
 * @returns {Bead[]}
 */
export function parseBeads(stdout, step) {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new EvidenceError(`bd ${step} printed output that is not JSON`, { step });
  }
  if (!Array.isArray(parsed)) {
    const message = /** @type {{ error?: unknown }} */ (parsed).error;
    throw new EvidenceError(
      typeof message === 'string' ? message : `bd ${step} did not print a bead array`,
      { step },
    );
  }
  return /** @type {Bead[]} */ (parsed);
}

/**
 * Read the feature and its children. Two reads, both read-only: the feature bead carries its
 * own trail, and the children carry the stages, statuses and dispatch records.
 * @param {object} input
 * @param {string} input.beadId
 * @param {Runner} input.bd
 * @returns {Promise<{ feature: Bead, children: Bead[] }>}
 */
export async function collect({ beadId, bd }) {
  const featureBeads = parseBeads(await bd(['show', beadId, '--json', '--readonly']), 'show');
  const feature = featureBeads.find((bead) => bead.id === beadId) ?? featureBeads[0];
  if (feature === undefined) {
    throw new EvidenceError(`bd show ${beadId} --json printed no bead`, { step: 'bd show' });
  }
  assertPipelineBead(feature);
  const children = parseBeads(await bd(['children', beadId, '--json', '--readonly']), 'children');
  return { feature, children };
}

/**
 * A bead that does not own a pipeline has no evidence to resolve: a stage chore is one stage
 * of a pipeline, and a decision bead carries none. Refusing the id names what to pass instead.
 * @param {Bead} bead
 */
export function assertPipelineBead(bead) {
  const type = bead.issue_type;
  if (type === undefined || !PIPELINE_TYPES.has(type)) {
    const named = type === undefined ? 'no issue type' : `a ${type}`;
    throw new UsageError(
      `${bead.id} is not a feature-shaped bead (${named}); pass the bead whose children are the pipeline — an epic, feature, task, bug, story, spike or milestone`,
    );
  }
}

// ─── CLI ──────────────────────────────────────────────────────────────────────

/**
 * Resolve one feature's evidence. Every collaborator is injected, so a test drives the whole
 * path with a tracker double and a fixture session store.
 * @param {string[]} argv
 * @param {object} deps
 * @param {Runner} [deps.bd]
 * @param {Record<string, string | undefined>} [deps.env]
 * @param {string} [deps.home]
 * @param {string} [deps.cwd]
 * @returns {Promise<{ evidence: Evidence, output: string }>}
 */
export async function runCli(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const options = parseArgs(argv, { env, cwd: deps.cwd ?? process.cwd() });
  if (options.help) return { evidence: emptyEvidence(), output: USAGE };

  const bd = deps.bd ?? makeRunner(options.bdBin, options.cwd);
  const { feature, children } = await collect({ beadId: options.beadId, bd });

  /** @type {Record<Harness, string>} */
  const roots = {
    pi: sessionRoot({ harness: 'pi', home: deps.home ?? homeDirectory(), env, override: options.piSessions }),
    claude: sessionRoot({
      harness: 'claude',
      home: deps.home ?? homeDirectory(),
      env,
      override: options.claudeSessions,
    }),
  };

  const sessions = await resolveSessions({
    feature,
    children,
    harnesses: options.harnesses,
    roots,
  });

  const evidence = buildEvidence({ feature, children, sessions });
  return { evidence, output: `${JSON.stringify(evidence, null, 2)}\n` };
}

/** The object `--help` returns in place of a read, so a caller always gets the same shape.
 * @returns {Evidence} */
function emptyEvidence() {
  return {
    schemaVersion: SCHEMA_VERSION,
    feature: { id: '', title: '', status: 'unknown' },
    transcripts: false,
    sessions: [],
    children: [],
    defects: [],
    fixRounds: [],
    blocked: [],
    redispatched: [],
    gate: gateEvidence({ defects: [], fixRounds: [], blocked: [], redispatched: [] }),
  };
}

const USAGE = `Usage: node evidence.mjs <feature-id> [options]

Prints one JSON object: the session files a retro may read (path and time range), the
children with their stages and statuses, the defect:* labels, the stage:fix children, the
blocked or re-dispatched stages, and the gate verdict — owed or clean, with every signal it
checked. It reads beads only, never summarises and never calls a model.

Options:
  --cwd <dir>               Where bd runs (default: the working directory)
  --bd <path>               The bd binary to use (default: $BD_PATH, then bd)
  --harness pi|claude|both  Which session stores to search (default: both)
  --pi-sessions <dir>       pi's session store (default: $${PI_SESSION_ENV}, then ~/.pi/agent/sessions)
  --claude-sessions <dir>   claude's session store (default: $${CLAUDE_SESSION_ENV}, then ~/.claude/projects)
  -h, --help                Print this text

Exit codes: 0 the evidence printed; 1 the bead could not be read; 2 the arguments or the bead's
type are not usable.
`;

/**
 * The process entry point: print the evidence on stdout, the failure on stderr, and set the
 * exit code the failure class names.
 * @param {string[]} argv
 * @param {object} [deps]
 * @returns {Promise<number>}
 */
export async function main(argv, deps = {}) {
  try {
    const { output } = await runCli(argv, deps);
    process.stdout.write(output);
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(`evidence: ${error.message}\n\n${USAGE}`);
      return 2;
    }
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`evidence: ${message}\n`);
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
