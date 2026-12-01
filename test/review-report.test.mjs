// Tests for skills/review/review-report/scripts/report.mjs — the aggregate that turns
// `defect:<class>` labels into one report, and files it only when asked to.
//
// Every case drives the module through `runCli` with an in-memory tracker, so the report a
// project sees is the thing asserted. The one subprocess case proves the CLI path itself:
// the two tracker reads reach a `bd` binary as argv arrays, and both carry `--all`.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { createTempRoot } from './helpers/temp-root.mjs';
import { installClaude } from '../bin/installers/claude.mjs';
import { installPi } from '../bin/installers/pi.mjs';
import {
  DEFECT_OWNERS,
  DEFECT_QUERY,
  parseLensVocabulary,
  readVocabulary,
  readVocabularyTable,
  runCli,
} from '../skills/review/review-report/scripts/report.mjs';

const tempRoot = createTempRoot('review-report-');
const execFileAsync = promisify(execFile);

const testDir = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(testDir, '..');
const SKILLS = join(REPO_ROOT, 'skills');
const SCRIPT = join(SKILLS, 'review', 'review-report', 'scripts', 'report.mjs');
const VOCABULARY_SKILL_FILE = join(SKILLS, 'review', 'review-defects', 'SKILL.md');

const NOW = new Date('2026-05-01T10:00:00Z');
/** Makes the network unreachable in the subprocess, so a filing run proves it needs none. */
const NETWORK_GUARD = new URL('./helpers/block-network-access.mjs', import.meta.url);

/** A child-process call that returns stdout. @typedef {(args: string[]) => Promise<string>} Runner */

/** One bead, with only the fields this report reads.
 * @typedef {object} Bead
 * @property {string} id
 * @property {string[]} labels
 * @property {string | null} parent
 * @property {{ depends_on_id: string, type: string }[]} dependencies
 */

// ─── Fixtures ─────────────────────────────────────────────────────────────────

/**
 * Build one bead, with only the fields this report reads.
 * @param {Partial<Bead>} [overrides] @returns {Bead}
 */
function createBead(overrides = {}) {
  return { id: 'bd-1', labels: [], parent: null, dependencies: [], ...overrides };
}

/**
 * A tracker double: answers the bulk read with `beads` and the defect read with `defects`,
 * and records the argv of every call.
 * @param {{ beads?: Bead[], defects?: Bead[] }} [seed]
 * @returns {{ runner: Runner, calls: string[][] }}
 */
function createTracker({ beads = [], defects = [] } = {}) {
  /** @type {string[][]} */
  const calls = [];
  /** @type {Runner} */
  const runner = async (args) => {
    calls.push(args);
    return JSON.stringify(args.includes('--label-pattern') ? defects : beads);
  };
  return { runner, calls };
}

/** A git double that reports one remote, as a repository with an origin does.
 * @type {Runner} */
const gitWithRemote = async () => 'git@github.com:acme/widgets.git\n';

/**
 * Run a report against a tracker double and return everything the caller can observe.
 *
 * `env` is the whole environment a filing run resolves its destination from, so a case that
 * files never reads the machine's own configuration and never writes outside its temp root.
 * @param {{ beads?: Bead[], defects?: Bead[], argv?: string[], git?: Runner, cwd?: string,
 *           env?: Record<string, string>, now?: Date }} [input]
 */
async function report({ beads = [], defects = [], argv = [], git = gitWithRemote, cwd, env, now = NOW } = {}) {
  const tracker = createTracker({ beads, defects });
  const result = await runCli(argv, {
    bd: tracker.runner,
    git,
    now,
    scriptPath: SCRIPT,
    cwd: cwd ?? REPO_ROOT,
    ...(env === undefined ? {} : { env }),
  });
  return { ...result, bdCalls: tracker.calls };
}

// ─── Vocabulary and mapping ───────────────────────────────────────────────────

describe('vocabulary', () => {
  it('reads the twelve classes review-defects owns', async () => {
    const vocabulary = await readVocabulary(SCRIPT);

    assert.deepEqual(vocabulary.sort(), [
      'ambiguous-rule',
      'criteria-unmet',
      'docs-drift',
      'missing-proof',
      'regression',
      'scope-creep',
      'silent-degradation',
      'style-violation',
      'test-cannot-fail',
      'test-unproven',
      'unclassified',
      'unsafe-instruction',
    ]);
  });

  it('maps every class to a skill that exists on disk', async () => {
    const vocabulary = await readVocabulary(SCRIPT);
    const entries = await readdir(SKILLS, { recursive: true, withFileTypes: true });
    const skillsPresent = new Set(
      entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name),
    );

    for (const name of vocabulary) {
      const owners = DEFECT_OWNERS[name];
      assert.ok(owners !== undefined && owners.length > 0, `${name} has no owning skill`);
      for (const owner of owners) {
        assert.ok(skillsPresent.has(owner), `${name} is mapped to ${owner}, which has no skill directory`);
      }
    }
  });

  it('counts a class the vocabulary does not name as drift, not as a class', async () => {
    const { stdout, model } = await report({
      beads: [],
      defects: [createBead({ id: 'bd-2.1', labels: ['defect:flaky-test'], parent: 'bd-2' })],
    });

    assert.deepEqual(model.defects.unknownClasses, ['flaky-test']);
    assert.equal(model.defects.labelled, 0);
    assert.match(stdout, /Unknown class in the labels: defect:flaky-test/);
  });
  it('names the lens each class may be raised by', async () => {
    const table = await readVocabularyTable(SCRIPT);
    assert.deepEqual(table.lenses, ['behaviour', 'quality', 'tests', 'security']);
    assert.deepEqual(table.classLens, {
      'test-unproven': 'tests',
      'test-cannot-fail': 'tests',
      'criteria-unmet': 'tests',
      'scope-creep': 'tests',
      'style-violation': 'quality',
      'missing-proof': 'tests',
      regression: 'behaviour',
      'docs-drift': 'quality',
      'unsafe-instruction': 'security',
      'ambiguous-rule': 'quality',
      'silent-degradation': 'behaviour',
      unclassified: 'any',
    });
  });
  it('refuses a class mapped to a lens the skill does not document', async () => {
    const markdown = await readFile(VOCABULARY_SKILL_FILE, 'utf-8');
    const broken = markdown.replace(
      '| The criterion, quoted, and what is absent. | tests |',
      '| The criterion, quoted, and what is absent. | testz |',
    );
    assert.notEqual(broken, markdown, 'the fixture did not change the criteria-unmet row');
    assert.throws(() => parseLensVocabulary(broken), /maps criteria-unmet to lens "testz"/);
  });
  it('refuses a class whose Lens cell is empty, rather than dropping it from a count', async () => {
    const markdown = await readFile(VOCABULARY_SKILL_FILE, 'utf-8');
    const broken = markdown.replace(
      '| The criterion, quoted, and what is absent. | tests |',
      '| The criterion, quoted, and what is absent. |  |',
    );
    assert.notEqual(broken, markdown, 'the fixture did not change the criteria-unmet row');
    assert.throws(() => parseLensVocabulary(broken), /names no lens for criteria-unmet/);
  });
});

// ─── Degradation ──────────────────────────────────────────────────────────────

describe('degradation', () => {
  it('reports no defect count when no label is set', async () => {
    const { stdout, model } = await report({ beads: [createBead({ id: 'bd-1.1', labels: ['stage:review'] })] });

    assert.equal(model.defects.labelled, 0);
    assert.match(stdout, /No defect label is set on any bead, closed beads included/);
    assert.doesNotMatch(stdout, /unconfirmed defects? across/);
  });

  it('reports a snapshot and no trend for a single labelled defect', async () => {
    const { stdout } = await report({
      beads: [],
      defects: [
        createBead({ id: 'bd-3.4', labels: ['defect:criteria-unmet'], parent: 'bd-3' }),
      ],
    });

    assert.match(stdout, /1 unconfirmed defect across 1 change\./);
    assert.match(stdout, /None — no previous report was named\. This is a snapshot, not a trend\./);
    assert.match(stdout, /example: bd-3\.4/);
  });

  it('reports no review rate when no review chore is recorded', async () => {
    const { stdout, model } = await report({ beads: [createBead({ id: 'bd-1.1' })] });

    assert.equal(model.reviews.rate, null);
    assert.match(stdout, /No review stage chore is recorded in this tracker, so no rate is reported/);
  });
});

// ─── Defect counts ────────────────────────────────────────────────────────────

describe('defect counts', () => {
  it('counts every class when the whole vocabulary is labelled', async () => {
    const vocabulary = await readVocabulary(SCRIPT);
    const defects = vocabulary.map((name, index) =>
      createBead({ id: `bd-5.${index + 1}`, labels: [`defect:${name}`], parent: `bd-5.${index + 1}` }),
    );

    const { stdout, model } = await report({ beads: [], defects });

    assert.equal(Object.keys(model.defects.byClass).length, 12);
    assert.equal(model.defects.labelled, 12);
    assert.match(stdout, /Top 3 of 12 classes\./);
    assert.match(stdout, /12 unconfirmed defects across 12 changes\./);
  });

  it('names the owning skill and two examples for each class it prints', async () => {
    const { stdout } = await report({
      beads: [],
      defects: [
        createBead({ id: 'bd-6.1', labels: ['defect:test-unproven'], parent: 'bd-6' }),
        createBead({ id: 'bd-6.2', labels: ['defect:test-unproven'], parent: 'bd-6' }),
        createBead({ id: 'bd-6.3', labels: ['defect:test-unproven'], parent: 'bd-7' }),
      ],
    });

    assert.match(stdout, /1\. test-unproven {2}3 defects in 2 changes · owners: style-tests\/SKILL\.md, implement-task\/SKILL\.md/);
    assert.match(stdout, /examples: bd-6\.1, bd-6\.2/);
  });

  it('attributes a fix round to the stage its fresh chore re-runs', async () => {
    const { stdout, model } = await report({
      beads: [
        createBead({ id: 'bd-4', labels: [] }),
        createBead({ id: 'bd-4.1', labels: ['stage:review'], parent: 'bd-4' }),
        createBead({ id: 'bd-4.2', labels: ['stage:fix'], parent: 'bd-4' }),
        createBead({
          id: 'bd-4.3',
          labels: ['stage:review'],
          parent: 'bd-4',
          dependencies: [{ depends_on_id: 'bd-4.2', type: 'blocks' }],
        }),
      ],
    });

    assert.equal(model.fixRounds.byStage.review, 1);
    assert.equal(model.fixRounds.unattributed, 0);
    assert.equal(model.reviews.cohorts, 1);
    assert.equal(model.reviews.firstPass, 0);
    assert.match(stdout, /0 of 1 review cohorts passed with no fix round — 0%/);
    assert.match(stdout, /1 in total across 1 change — review 1/);
  });

  it('reports a fix round that names no stage as unattributed', async () => {
    const { stdout, model } = await report({
      beads: [createBead({ id: 'bd-8.1', labels: ['stage:fix'], parent: 'bd-8' })],
    });

    assert.equal(model.fixRounds.unattributed, 1);
    assert.match(stdout, /1 in total across 1 change — unattributed 1/);
  });
  it('groups the findings by the lens each class names', async () => {
    const { stdout, model } = await report({
      defects: [
        createBead({ id: 'bd-20.1', labels: ['defect:criteria-unmet'], parent: 'bd-20' }),
        createBead({ id: 'bd-20.2', labels: ['defect:style-violation'], parent: 'bd-20' }),
        createBead({ id: 'bd-20.3', labels: ['defect:style-violation'], parent: 'bd-21' }),
        createBead({ id: 'bd-20.4', labels: ['defect:unsafe-instruction'], parent: 'bd-21' }),
        createBead({ id: 'bd-20.5', labels: ['defect:regression'], parent: 'bd-22' }),
      ],
    });
    assert.deepEqual(model.defects.byLens, {
      quality: { count: 2, changes: 2 },
      tests: { count: 1, changes: 1 },
      security: { count: 1, changes: 1 },
      behaviour: { count: 1, changes: 1 },
    });
    assert.equal(model.defects.noLens, 0);
    assert.match(stdout, /quality 2 · behaviour 1 · security 1 · tests 1/);
    assert.match(stdout, /quality accounts for 2 of 5/);
  });
  it('counts a class that names no lens apart from every lens', async () => {
    const { stdout, model } = await report({
      defects: [
        createBead({ id: 'bd-21.1', labels: ['defect:unclassified'], parent: 'bd-21' }),
        createBead({ id: 'bd-21.2', labels: ['defect:regression'], parent: 'bd-21' }),
      ],
    });
    assert.equal(model.defects.noLens, 1);
    assert.match(stdout, /behaviour 1/);
    assert.match(stdout, /No lens: 1 `defect:unclassified` finding\./);
  });
  it('says no lens is counted when the only class names none', async () => {
    const { stdout } = await report({
      defects: [createBead({ id: 'bd-22.1', labels: ['defect:unclassified'], parent: 'bd-22' })],
    });
    assert.match(stdout, /No class names a lens: every finding is `defect:unclassified`\./);
  });
  it('names the drift, not an absent label, when the only defect label is an unknown class', async () => {
    const { stdout, model } = await report({
      defects: [createBead({ id: 'bd-25.1', labels: ['defect:flaky-test'], parent: 'bd-25' })],
    });

    assert.deepEqual(model.defects.unknownClasses, ['flaky-test']);
    assert.equal(model.defects.labelled, 0);
    assert.match(stdout, /No class in the vocabulary is set on any bead, so no lens is counted\./);
    assert.match(stdout, /are vocabulary drift, and a class outside the vocabulary names no lens\./);
    assert.doesNotMatch(stdout, /No defect label is set on any bead/);
  });
  it('reports no lens count when no defect label is set', async () => {
    const { stdout } = await report({ beads: [createBead({ id: 'bd-23.1', labels: ['stage:review'] })] });
    assert.match(stdout, /so no lens is counted\. Absent is not zero\./);
  });
});

// ─── Change since the previous report ─────────────────────────────────────────

describe('change since the previous report', () => {
  it('records the report as the baseline when --record is passed', async () => {
    const dir = await tempRoot.createWorkspace();
    const baseline = join(dir, 'defect-report.json');

    await report({
      defects: [createBead({ id: 'bd-9.1', labels: ['defect:scope-creep'], parent: 'bd-9' })],
      argv: ['--baseline', baseline, '--record'],
    });

    const recorded = JSON.parse(await readFile(baseline, 'utf-8'));

    assert.equal(recorded.schema, 1);
    assert.equal(recorded.defects.byClass['scope-creep'].count, 1);
    assert.equal(recorded.generatedAt, '2026-05-01T10:00:00Z');
  });

  it('compares against the report kept at the baseline path', async () => {
    const dir = await tempRoot.createWorkspace();
    const baseline = join(dir, 'defect-report.json');
    await writeFile(
      baseline,
      JSON.stringify({
        schema: 1,
        generatedAt: '2026-04-01T10:00:00Z',
        defects: {
          labelled: 1,
          changes: 1,
          byClass: { 'scope-creep': { count: 1, changes: 1, beads: ['bd-1.1'] } },
          unknownClasses: [],
        },
        reviews: { cohorts: 2, firstPass: 1, rate: 0.5 },
        fixRounds: { total: 1, changes: 1, byStage: { review: 1 }, unattributed: 0 },
      }),
    );

    const { stdout } = await report({
      beads: [
        createBead({ id: 'bd-2.1', labels: ['stage:review'], parent: 'bd-2' }),
        createBead({ id: 'bd-2.2', labels: ['stage:review'], parent: 'bd-2' }),
      ],
      defects: [
        createBead({ id: 'bd-2.3', labels: ['defect:scope-creep'], parent: 'bd-2' }),
        createBead({ id: 'bd-2.4', labels: ['defect:test-unproven'], parent: 'bd-2' }),
      ],
      argv: ['--baseline', baseline],
    });

    assert.match(stdout, /test-unproven 1 \(\+1\)/);
    assert.match(stdout, /First-pass review rate 0% \(from 50%, -50 points\)/);
  });

  it('reports no trend when the baseline path holds no report', async () => {
    const dir = await tempRoot.createWorkspace();
    const baseline = join(dir, 'defect-report.json');

    const { stdout } = await report({
      defects: [createBead({ id: 'bd-10.1', labels: ['defect:regression'], parent: 'bd-10' })],
      argv: ['--baseline', baseline],
    });

    assert.match(stdout, /no report exists at .*defect-report\.json yet\. This is a snapshot, not a trend\./);
  });

  it('says there is no trend yet when the comparison holds one defect', async () => {
    const dir = await tempRoot.createWorkspace();
    const baseline = join(dir, 'defect-report.json');
    await writeFile(baseline, JSON.stringify({ schema: 1, defects: { labelled: 0, byClass: {} }, reviews: {}, fixRounds: {} }));

    const { stdout } = await report({
      defects: [createBead({ id: 'bd-11.1', labels: ['defect:missing-proof'], parent: 'bd-11' })],
      argv: ['--baseline', baseline],
    });

    assert.match(stdout, /1 labelled defect: a single data point, so there is no trend yet\./);
  });

  it('refuses a baseline file it did not write', async () => {
    const dir = await tempRoot.createWorkspace();
    const baseline = join(dir, 'defect-report.json');
    await writeFile(baseline, JSON.stringify({ schema: 99 }));

    await assert.rejects(
      report({ defects: [], argv: ['--baseline', baseline] }),
      /declares schema 99, this script writes 1/,
    );
  });

  it('refuses --record without a baseline path', async () => {
    await assert.rejects(report({ argv: ['--record'] }), /--record needs --baseline <path>/);
  });
  it('compares the per-lens counts against the baseline', async () => {
    const dir = await tempRoot.createWorkspace();
    const baseline = join(dir, 'defect-report.json');
    await writeFile(
      baseline,
      JSON.stringify({
        schema: 1,
        generatedAt: '2026-04-01T10:00:00Z',
        defects: {
          labelled: 1,
          changes: 1,
          byClass: { regression: { count: 1, changes: 1, beads: ['bd-24.1'] } },
          byLens: { behaviour: { count: 1, changes: 1 } },
          noLens: 0,
          unknownClasses: [],
        },
        reviews: {},
        fixRounds: {},
      }),
    );
    const { stdout } = await report({
      defects: [
        createBead({ id: 'bd-24.2', labels: ['defect:regression'], parent: 'bd-24' }),
        createBead({ id: 'bd-24.3', labels: ['defect:docs-drift'], parent: 'bd-24' }),
      ],
      argv: ['--baseline', baseline],
    });
    assert.match(stdout, /Rejections by lens quality 1 \(\+1\)/);
  });
  it('says a baseline without lens counts is not compared', async () => {
    const dir = await tempRoot.createWorkspace();
    const baseline = join(dir, 'defect-report.json');
    await writeFile(
      baseline,
      JSON.stringify({ schema: 1, defects: { labelled: 0, byClass: {} }, reviews: {}, fixRounds: {} }),
    );
    const { stdout } = await report({
      defects: [createBead({ id: 'bd-25.1', labels: ['defect:regression'], parent: 'bd-25' })],
      argv: ['--baseline', baseline],
    });
    assert.match(stdout, /the baseline records no lens counts, so they are not compared/);
  });
});

// ─── Filing ───────────────────────────────────────────────────────────────────

/** A destination nothing else can read, and the environment that chooses it.
 * @returns {Promise<{ dir: string, env: Record<string, string> }>} */
async function filingDestination() {
  const dir = await tempRoot.createWorkspace();
  return { dir, env: { AGENT_CORTEX_FEEDBACK_DEST: `dir:${dir}` } };
}

/** The item markdown files in a destination directory, sorted.
 * @param {string} dir @returns {Promise<string[]>} */
async function itemFiles(dir) {
  return (await readdir(dir).catch(() => [])).filter((name) => name.endsWith('.md')).sort();
}

describe('filing', () => {
  it('writes no item unless --file is passed', async () => {
    const { dir, env } = await filingDestination();
    const { stdout } = await report({
      defects: [createBead({ id: 'bd-12.1', labels: ['defect:docs-drift'], parent: 'bd-12' })],
      env,
    });

    assert.deepEqual(await itemFiles(dir), []);
    assert.match(stdout, /Defect report — acme\/widgets/);
  });

  it('writes one item through the feedback writer and prints its local path', async () => {
    const { dir, env } = await filingDestination();
    const { filed, stdout } = await report({
      defects: [createBead({ id: 'bd-13.1', labels: ['defect:style-violation'], parent: 'bd-13' })],
      argv: ['--file'],
      env,
    });

    const names = await itemFiles(dir);
    assert.equal(names.length, 1, `expected one item, found ${names.join(', ')}`);
    assert.equal(filed, join(dir, names[0]));
    assert.ok(stdout.includes(`Filed: ${join(dir, names[0])}`), stdout);
    assert.match(stdout, /mode · new item/);
    assert.match(stdout, /dest · AGENT_CORTEX_FEEDBACK_DEST/);
  });

  it('writes the report text itself as the item body, under the report\'s own scope', async () => {
    const { dir, env } = await filingDestination();
    await report({
      defects: [createBead({ id: 'bd-14.1', labels: ['defect:docs-drift'], parent: 'bd-14' })],
      argv: ['--file'],
      env,
    });

    const [name] = await itemFiles(dir);
    const text = await readFile(join(dir, name), 'utf-8');

    assert.match(text, /^title: "Defect report — acme\/widgets — 2026-05-01T10:00:00Z"$/m);
    assert.match(text, /^date: 2026-05-01T10:00:00Z$/m);
    assert.match(text, /^source: "review-report"$/m);
    assert.match(text, /^area: "acme\/widgets"$/m);
    assert.match(text, /^severity: low$/m);
    // The measurement is unchanged: the body is the rendered report, verbatim.
    assert.ok(text.includes('Defect report — acme/widgets'), text);
    assert.ok(text.includes('1 unconfirmed defect across 1 change.'), text);
    assert.equal(text.includes('issues/'), false, 'no issue url may reach the item');
  });

  it('files into the directory --dir names, for that run only', async () => {
    const { dir: named } = await filingDestination();
    const { dir: fromEnv, env } = await filingDestination();

    const withFlag = await report({ argv: ['--file', '--dir', named], env });

    const namedItems = await itemFiles(named);
    assert.equal(namedItems.length, 1, '--dir is the destination the item lands in');
    assert.equal(withFlag.filed, join(named, namedItems[0]));
    assert.match(withFlag.stdout, /dest · --dir/);
    assert.deepEqual(await itemFiles(fromEnv), [], 'the environment destination loses to --dir');

    const withoutFlag = await report({ argv: ['--file'], env });

    const envItems = await itemFiles(fromEnv);
    assert.equal(envItems.length, 1, 'a run without --dir returns to the default destination');
    assert.equal(withoutFlag.filed, join(fromEnv, envItems[0]));
    assert.match(withoutFlag.stdout, /dest · AGENT_CORTEX_FEEDBACK_DEST/);
    assert.equal((await itemFiles(named)).length, 1, 'the --dir choice does not persist to the next run');
  });

  it('files one item per run when two runs report the same instant', async () => {
    const { dir, env } = await filingDestination();
    const defects = [createBead({ id: 'bd-16.1', labels: ['defect:docs-drift'], parent: 'bd-16' })];

    const first = await report({ defects, argv: ['--file'], env });
    const second = await report({ defects, argv: ['--file'], env });

    assert.equal((await itemFiles(dir)).length, 2, 'a repeated instant is still a second filing');
    assert.notEqual(second.filed, first.filed);
  });

  it("prints the writer's refusal in one line and keeps the writer's exit code", async () => {
    const root = await tempRoot.createWorkspace();
    const script = await vendorSkill(root);
    const env = await makeStubs(root);

    const refusals = [
      { dest: 'not a dir', reason: /Unsupported destination "not a dir"/ },
      { dest: 'issues:acme/widgets', reason: /Refusing AGENT_CORTEX_FEEDBACK_DEST/ },
    ];
    for (const { dest, reason } of refusals) {
      const run = await runScript({ script, cwd: root, env: { ...env, AGENT_CORTEX_FEEDBACK_DEST: dest } });

      assert.equal(run.exitCode, 2, `AGENT_CORTEX_FEEDBACK_DEST=${dest}: ${run.stderr}`);
      assert.equal(run.stderr.trimEnd().split('\n').length, 1, `one line, no stack trace: ${run.stderr}`);
      assert.match(run.stderr, reason);
      assert.match(run.stdout, /Defect report — acme\/widgets/);
    }
  });

  it('keeps the exit code of a destination config it cannot parse', async () => {
    const root = await tempRoot.createWorkspace();
    const script = await vendorSkill(root);
    const env = await makeStubs(root);
    await mkdir(join(env.HOME, '.agent-cortex'), { recursive: true });
    await writeFile(join(env.HOME, '.agent-cortex', 'feedback.json'), 'not json\n');

    const run = await runScript({ script, cwd: root, env });

    assert.equal(run.exitCode, 2, run.stderr);
    assert.equal(run.stderr.trimEnd().split('\n').length, 1, `one line, no stack trace: ${run.stderr}`);
    assert.match(run.stderr, /^review-report: .*feedback\.json is not JSON/);
  });

  it('refuses --repo, which no longer chooses a destination', async () => {
    const { env } = await filingDestination();

    await assert.rejects(
      report({ defects: [], argv: ['--file', '--repo', 'acme/widgets'], env }),
      /unknown argument: --repo/,
    );
  });

  it('names a project with no git remote by its directory', async () => {
    const dir = await tempRoot.createWorkspace();
    /** @param {string[]} args */
    const gitWithoutRemote = async (args) => {
      if (args[0] === 'remote') throw new Error('no such remote origin');
      return `${dir}\n`;
    };

    const { model } = await report({ defects: [], git: gitWithoutRemote, cwd: dir });

    assert.match(model.project ?? '', /^workspace-\S+ \(no git remote\)$/);
  });
});

// ─── Staged installs ─────────────────────────────────────────────────────────

/**
 * Stub binaries for the two commands a filing run shells out to, so a subprocess reaches no
 * tracker and no git remote. Written async throughout: `check-no-sync` scans test/.
 *
 * `HOME` points into the same workspace, so a run that resolves the default destination writes
 * there and never into the machine's own home.
 * @param {string} dir @returns {Promise<Record<string, string>>}
 */
async function makeStubs(dir) {
  const bin = join(dir, 'bin');
  await mkdir(bin, { recursive: true });
  const home = join(dir, 'home');
  await mkdir(home, { recursive: true });
  await writeFile(join(bin, 'bd'), ["#!/usr/bin/env node", "process.stdout.write('[]');"].join('\n'));
  await writeFile(
    join(bin, 'git'),
    [
      '#!/usr/bin/env node',
      "if (process.argv[2] === 'remote') { process.stdout.write('git@github.com:acme/widgets.git\\n'); }",
      "else { process.stdout.write(process.cwd() + '\\n'); }",
    ].join('\n'),
  );
  await execFileAsync('chmod', ['755', join(bin, 'bd'), join(bin, 'git')]);
  return {
    ...process.env,
    HOME: home,
    BD_PATH: join(bin, 'bd'),
    GIT_PATH: join(bin, 'git'),
  };
}

/**
 * Run a report script as its own process, from a directory outside this checkout, with the
 * network unreachable: the item is a local file, so a filing run must import no network module.
 * @param {{ script: string, cwd: string, env: Record<string, string>, argv?: string[] }} input
 * @returns {Promise<{ exitCode: number, stdout: string, stderr: string }>}
 */
async function runScript({ script, cwd, env, argv = ['--file'] }) {
  try {
    const { stdout, stderr } = await execFileAsync(
      process.execPath,
      ['--import', NETWORK_GUARD.href, script, ...argv],
      { cwd, env },
    );
    return { exitCode: 0, stdout, stderr };
  } catch (error) {
    const failure = /** @type {{ code?: number, stdout?: string, stderr?: string }} */ (error);
    return { exitCode: failure.code ?? 1, stdout: failure.stdout ?? '', stderr: failure.stderr ?? '' };
  }
}

/**
 * Copy the report skill, the vocabulary it reads and the writer it files through into `root`, so
 * they can be run as a vendored copy that carries no install manifest of its own.
 * @param {string} root @returns {Promise<string>}
 */
async function vendorSkill(root) {
  const reportDir = join(root, 'skills', 'review-report', 'scripts');
  await mkdir(reportDir, { recursive: true });
  await mkdir(join(root, 'skills', 'review-defects'), { recursive: true });
  await mkdir(join(root, 'scripts', 'lib'), { recursive: true });
  await copyFile(SCRIPT, join(reportDir, 'report.mjs'));
  await copyFile(VOCABULARY_SKILL_FILE, join(root, 'skills', 'review-defects', 'SKILL.md'));
  for (const file of ['feedback.mjs', 'yaml-scalar.mjs']) {
    await copyFile(join(REPO_ROOT, 'scripts', 'lib', file), join(root, 'scripts', 'lib', file));
  }
  return join(reportDir, 'report.mjs');
}

describe('staged install', () => {
  it('writes one local item from a staged pi install', async () => {
    const root = await tempRoot.createWorkspace();
    const output = join(root, 'pi');
    const dest = await tempRoot.createWorkspace();
    await installPi({ root: REPO_ROOT, output, warn: () => {} });
    const env = await makeStubs(root);

    const run = await runScript({
      script: join(output, 'skills', 'review', 'review-report', 'scripts', 'report.mjs'),
      cwd: root,
      env: { ...env, AGENT_CORTEX_FEEDBACK_DEST: `dir:${dest}` },
    });

    assert.equal(run.exitCode, 0, run.stderr);
    assert.equal((await itemFiles(dest)).length, 1, run.stdout + run.stderr);
    assert.match(run.stdout, new RegExp(`Filed: ${dest}/`));
    assert.equal(run.stdout.includes('issues/'), false, 'no issue may be opened');
  });

  it('writes one local item from a staged claude install', async () => {
    const root = await tempRoot.createWorkspace();
    const output = join(root, 'claude');
    const dest = await tempRoot.createWorkspace();
    await installClaude({ root: REPO_ROOT, output, warn: () => {} });
    const env = await makeStubs(root);

    const run = await runScript({
      script: join(output, 'skills', 'review-report', 'scripts', 'report.mjs'),
      cwd: root,
      env: { ...env, AGENT_CORTEX_FEEDBACK_DEST: `dir:${dest}` },
    });

    assert.equal(run.exitCode, 0, run.stderr);
    assert.equal((await itemFiles(dest)).length, 1, run.stdout + run.stderr);
    assert.match(run.stdout, new RegExp(`Filed: ${dest}/`));
    assert.equal(run.stdout.includes('issues/'), false, 'no issue may be opened');
  });

  it('reads the lens each class names out of a staged install', async () => {
    const root = await tempRoot.createWorkspace();
    const output = join(root, 'claude');
    await installClaude({ root: REPO_ROOT, output, warn: () => {} });
    const table = await readVocabularyTable(join(output, 'skills', 'review-report', 'scripts', 'report.mjs'));
    assert.deepEqual(table.lenses, ['behaviour', 'quality', 'tests', 'security']);
    assert.equal(table.classLens['unsafe-instruction'], 'security');
    assert.equal(table.classLens.unclassified, 'any');
  });

  it('files into the default destination from a copy that carries no install manifest', async () => {
    const root = await tempRoot.createWorkspace();
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ name: 'consumer-app', repository: 'https://github.com/acme/consumer' }),
    );
    const script = await vendorSkill(root);
    const env = await makeStubs(root);

    const run = await runScript({ script, cwd: root, env });

    assert.equal(run.exitCode, 0, run.stderr);
    assert.equal((await itemFiles(join(env.HOME, '.agent-cortex', 'feedback'))).length, 1, run.stdout);
    assert.match(run.stdout, /dest · default/);
    assert.equal(run.stdout.includes('acme/consumer'), false, 'a manifest must choose nothing');
  });

  it('prints the report before it writes, so a failed write loses no measurement', async () => {
    const root = await tempRoot.createWorkspace();
    const script = await vendorSkill(root);
    const env = await makeStubs(root);
    // A destination that exists as a file cannot be written into.
    const notADirectory = join(root, 'dest-is-a-file');
    await writeFile(notADirectory, 'not a directory\n');

    const run = await runScript({
      script,
      cwd: root,
      env: { ...env, AGENT_CORTEX_FEEDBACK_DEST: `dir:${notADirectory}` },
    });

    assert.equal(run.exitCode, 1);
    assert.match(run.stdout, /Defect report — acme\/widgets/);
    assert.match(run.stdout, /No defect label is set on any bead/);
    assert.match(run.stderr, /it is a file, not a directory/);
  });
});

// ─── The query itself ─────────────────────────────────────────────────────────

describe('tracker query', () => {
  it('keeps --all on the defect read, which closed beads need', () => {
    assert.deepEqual(DEFECT_QUERY.slice(0, 4), ['list', '--label-pattern', 'defect:*', '--all']);
    assert.ok(DEFECT_QUERY.includes('--readonly'));
  });

  it('reads the tracker through the bd binary it is given, as argv arrays', async () => {
    const dir = await tempRoot.createWorkspace();
    const state = join(dir, 'state.json');
    const bin = join(dir, 'bd');
    await writeFile(
      state,
      JSON.stringify({
        calls: [],
        beads: [
          { id: 'bd-14', labels: ['execution:afk'], parent: null, dependencies: [] },
          { id: 'bd-14.1', labels: ['stage:review'], parent: 'bd-14', dependencies: [] },
        ],
        defects: [],
      }),
    );
    await writeFile(
      bin,
      [
        '#!/usr/bin/env node',
        "const fs = require('node:fs/promises');",
        `const stateFile = ${JSON.stringify(state)};`,
        '(async () => {',
        '  const argv = process.argv.slice(2);',
        "  const current = JSON.parse(await fs.readFile(stateFile, 'utf8'));",
        '  current.calls.push(argv);',
        '  await fs.writeFile(stateFile, JSON.stringify(current));',
        "  const defect = argv.includes('--label-pattern');",
        "  process.stdout.write(JSON.stringify(defect ? current.defects : current.beads));",
        '})();',
      ].join('\n'),
    );
    await execFileAsync('chmod', ['755', bin]);

    const { stdout } = await execFileAsync(process.execPath, [SCRIPT], {
      env: { ...process.env, BD_PATH: bin },
      cwd: dir,
    });

    const recorded = JSON.parse(await readFile(state, 'utf-8'));
    assert.equal(recorded.calls.length, 2);
    for (const call of recorded.calls) assert.ok(call.includes('--all'));
    assert.ok(recorded.calls.some((/** @type {string[]} */ call) => call.includes('defect:*')));
    assert.match(stdout, /1 of 1 review cohorts passed with no fix round — 100%/);
    assert.match(stdout, /No defect label is set on any bead/);
  });
});
