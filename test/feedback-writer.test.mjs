// `ctx feedback` and the writer behind it: one finding becomes one local markdown
// item, and nothing reaches the network.
//
// Every run points `HOME` and the destination at a temp workspace, so no test reads
// or writes a real install and no path of one machine appears in the suite.
//
// The item's shape is defined in `skills/review/feedback/REFERENCE.md`. The cases
// below assert the behaviour that shape participates in — the front-matter keys the
// renderer emits and their order, the body it preserves, one dated line per
// recurrence — never a snapshot of the skill's own text.

import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

import { createTempRoot } from "./helpers/temp-root.mjs";
import { resolveDestination, fileFeedback } from "../scripts/lib/feedback.mjs";
import { unquoteScalar } from "../scripts/lib/yaml-scalar.mjs";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WRITER_MODULE = new URL("../scripts/lib/feedback.mjs", import.meta.url);
const NETWORK_GUARD = new URL("./helpers/block-network-access.mjs", import.meta.url);
const tempRoot = createTempRoot("agent-cortex-feedback-");

/**
 * One item, with every field the command defaults visible, so a case overrides only
 * the field it is about.
 * @param {Partial<import("../scripts/lib/feedback.mjs").FeedbackItem>} [overrides]
 * @returns {import("../scripts/lib/feedback.mjs").FeedbackItem}
 */
function createItem(overrides = {}) {
  return {
    title: "A skill names a document the install does not ship",
    date: "2026-05-01T10:00:00Z",
    source: "ralph worker, code stage",
    area: "feedback",
    severity: "medium",
    message:
      "## What happened\n\nThe read failed.\n\n## Evidence\n\n`skills/review/feedback/SKILL.md`.\n\n## Proposed change\n\nName it with a token.\n",
    ...overrides,
  };
}

/** @param {Partial<import("../scripts/lib/feedback.mjs").FeedbackDestination>} [overrides] */
async function createDestination(overrides = {}) {
  const path = await tempRoot.createWorkspace();
  /** @type {import("../scripts/lib/feedback.mjs").FeedbackDestination} */
  const destination = { kind: "dir", path, source: "default", ...overrides };
  return destination;
}

/**
 * The front-matter block of an item file, as key/value pairs.
 * @param {string} text
 * @returns {Record<string, string>}
 */
function frontMatter(text) {
  const end = text.indexOf("\n---", 4);
  assert.notEqual(end, -1, "the item carries a front-matter block");
  /** @type {Record<string, string>} */
  const fields = {};
  for (const line of text.slice(4, end).split("\n")) {
    const at = line.indexOf(":");
    fields[line.slice(0, at).trim()] = unquoteScalar(line.slice(at + 1));
  }
  return fields;
}

/** @param {string} dir @returns {Promise<string[]>} */
async function itemFiles(dir) {
  return (await readdir(dir).catch(() => [])).filter((name) => name.endsWith(".md")).sort();
}

/**
 * File one item in a child process where no network module resolves and no global
 * network function exists, so any network path the writer takes fails the run. The
 * injected network function is a thrower as well, so the seam it accepts is proven
 * unreached on the same run.
 * @param {import("../scripts/lib/feedback.mjs").FeedbackItem} item
 * @param {string} dir
 * @returns {Promise<{ exitCode: number, stdout: string, stderr: string }>}
 */
function fileFeedbackWithoutNetwork(item, dir) {
  const script = [
    `import { fileFeedback } from ${JSON.stringify(WRITER_MODULE.href)};`,
    `const result = await fileFeedback(${JSON.stringify(item)}, ${JSON.stringify({
      kind: "dir",
      path: dir,
      source: "default",
    })}, { fetch: () => { throw new Error("the writer reached the network"); } });`,
    "process.stdout.write(result.path);",
  ].join("\n");
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ["--import", NETWORK_GUARD.href, "--input-type=module", "-e", script],
      (error, stdout, stderr) => {
        resolve({ exitCode: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr });
      },
    );
  });
}

describe("resolveDestination", () => {
  it("uses AGENT_CORTEX_FEEDBACK_DEST before the config file and the default directory", async () => {
    const home = await tempRoot.createWorkspace();
    const fromEnv = await tempRoot.createWorkspace();
    const fromConfig = await tempRoot.createWorkspace();
    await mkdir(join(home, ".agent-cortex"), { recursive: true });
    await writeFile(join(home, ".agent-cortex", "feedback.json"), JSON.stringify({ dest: `dir:${fromConfig}` }));

    const destination = await resolveDestination({ AGENT_CORTEX_FEEDBACK_DEST: `dir:${fromEnv}` }, home);

    assert.deepEqual(destination, { kind: "dir", path: fromEnv, source: "AGENT_CORTEX_FEEDBACK_DEST" });
  });

  it("reads the destination from the config file when the environment names none", async () => {
    const home = await tempRoot.createWorkspace();
    const fromConfig = await tempRoot.createWorkspace();
    const configPath = join(home, ".agent-cortex", "feedback.json");
    await mkdir(dirname(configPath), { recursive: true });
    await writeFile(configPath, JSON.stringify({ dest: `dir:${fromConfig}` }));

    const destination = await resolveDestination({}, home);

    assert.deepEqual(destination, { kind: "dir", path: fromConfig, source: configPath });
  });

  it("falls back to the default directory under the home directory", async () => {
    const home = await tempRoot.createWorkspace();

    const destination = await resolveDestination({}, home);

    assert.deepEqual(destination, { kind: "dir", path: join(home, ".agent-cortex", "feedback"), source: "default" });
  });

  it("refuses issues:<owner>/<name> because an issue is a published record", async () => {
    const home = await tempRoot.createWorkspace();

    await assert.rejects(
      resolveDestination({ AGENT_CORTEX_FEEDBACK_DEST: "issues:jaybeeuu/agent-cortex" }, home),
      /AGENT_CORTEX_FEEDBACK_DEST[\s\S]*published record/,
    );
  });

  it("names the setting and the expected grammar for an unsupported scheme", async () => {
    const home = await tempRoot.createWorkspace();

    await assert.rejects(
      resolveDestination({ AGENT_CORTEX_FEEDBACK_DEST: "git:jaybeeuu/agent-cortex" }, home),
      /AGENT_CORTEX_FEEDBACK_DEST[\s\S]*dir:<path>/,
    );
  });
});

describe("fileFeedback", () => {
  it("renders the five front-matter keys in order and preserves the message body", async () => {
    const item = createItem();
    const destination = await createDestination();

    const result = await fileFeedback(item, destination);

    const text = await readFile(result.path, "utf8");
    assert.deepEqual(Object.keys(frontMatter(text)), ["title", "date", "source", "area", "severity"]);
    assert.deepEqual(frontMatter(text), {
      title: item.title,
      date: item.date,
      source: item.source,
      area: item.area,
      severity: item.severity,
    });
    assert.equal(text.slice(text.indexOf("\n---", 4) + 4).trim(), item.message.trim());
    assert.equal(result.created, true);
  });

  it("names the file for its date, area and slugged title", async () => {
    const destination = await createDestination();

    const result = await fileFeedback(createItem(), destination);

    assert.equal(result.path, join(destination.path, "2026-05-01-feedback-a-skill-names-a-document-the-install-does-not-ship.md"));
  });

  it("appends one dated evidence line to the item with the same area and title and creates no second file", async () => {
    const destination = await createDestination();
    const first = await fileFeedback(createItem(), destination);
    const firstText = await readFile(first.path, "utf8");

    const second = await fileFeedback(createItem({ date: "2026-06-02T09:30:00Z" }), destination);

    const files = await itemFiles(destination.path);
    assert.deepEqual(files, ["2026-05-01-feedback-a-skill-names-a-document-the-install-does-not-ship.md"]);
    assert.equal(second.path, first.path);
    assert.equal(second.created, false);
    const text = await readFile(second.path, "utf8");
    const evidence = text.slice(text.indexOf("## Evidence"), text.indexOf("## Proposed change"));
    assert.match(evidence, /`skills\/review\/feedback\/SKILL\.md`\./);
    assert.equal(evidence.match(/filed again/g)?.length, 1);
    // The line is the whole change: everything the first filing wrote survives as it was.
    assert.equal(
      text.replace(/^- 2026-06-02T09:30:00Z — filed again \(source: ralph worker, code stage\)\.\n/m, ""),
      firstText,
    );
  });

  it("files a new item when the caller asks for one, rather than appending to the item already there", async () => {
    const destination = await createDestination();
    const snapshot = createItem({
      title: "Defect report — acme/widgets — 2026-05-01T10:00:00Z",
      message: "Defect report — acme/widgets\nReported 2026-05-01T10:00:00Z.\n",
    });
    const first = await fileFeedback(snapshot, destination);

    const second = await fileFeedback(snapshot, destination, { newItem: true });

    assert.equal((await itemFiles(destination.path)).length, 2, "the second filing is its own item");
    assert.match(second.path, /-2\.md$/);
    assert.notEqual(second.path, first.path);
    assert.equal(second.created, true);
  });

  it("adds a numeric suffix when two titles share a slug", async () => {
    const destination = await createDestination();

    const first = await fileFeedback(createItem({ title: "Slug collision" }), destination);
    const second = await fileFeedback(createItem({ title: "Slug, collision" }), destination);
    const third = await fileFeedback(createItem({ title: "Slug/collision" }), destination);

    const names = [first, second, third].map((result) => result.path.slice(destination.path.length + 1));
    assert.deepEqual(names, [
      "2026-05-01-feedback-slug-collision.md",
      "2026-05-01-feedback-slug-collision-2.md",
      "2026-05-01-feedback-slug-collision-3.md",
    ]);
    const titles = await Promise.all(
      [first, second, third].map(async (result) => frontMatter(await readFile(result.path, "utf8")).title),
    );
    assert.deepEqual(titles, ["Slug collision", "Slug, collision", "Slug/collision"]);
  });

  it("fails when the destination is a file, naming the path, and writes nothing", async () => {
    const destination = await createDestination();
    const filePath = join(destination.path, "feedback.json");
    await writeFile(filePath, "{}");

    await assert.rejects(
      fileFeedback(createItem(), { kind: "dir", path: filePath, source: "AGENT_CORTEX_FEEDBACK_DEST" }),
      (error) => {
        const message = /** @type {Error} */ (error).message;
        assert.ok(message.includes(filePath), `the refusal names the path it cannot use: ${message}`);
        assert.match(message, /it is a file, not a directory/);
        return true;
      },
    );
    assert.deepEqual(await itemFiles(destination.path), []);
  });

  it("fails with the path and the reason when the directory cannot be created", async () => {
    const destination = await createDestination();
    const blocker = join(destination.path, "blocker");
    await writeFile(blocker, "");
    const unwritable = join(blocker, "feedback");

    await assert.rejects(fileFeedback(createItem(), { kind: "dir", path: unwritable, source: "default" }), (error) => {
      assert.match(/** @type {Error} */ (error).message, new RegExp(unwritable));
      assert.match(/** @type {Error} */ (error).message, /ENOTDIR|not a directory/);
      return true;
    });
    assert.deepEqual(await itemFiles(destination.path), []);
  });

  it("files two items when one title arrives under two areas", async () => {
    const destination = await createDestination();

    const alpha = await fileFeedback(createItem({ area: "alpha" }), destination);
    const beta = await fileFeedback(createItem({ area: "beta" }), destination);

    assert.deepEqual(await itemFiles(destination.path), [
      "2026-05-01-alpha-a-skill-names-a-document-the-install-does-not-ship.md",
      "2026-05-01-beta-a-skill-names-a-document-the-install-does-not-ship.md",
    ]);
    assert.notEqual(alpha.path, beta.path);
    assert.equal(beta.created, true);
    assert.equal(frontMatter(await readFile(alpha.path, "utf8")).area, "alpha");
    assert.equal(frontMatter(await readFile(beta.path, "utf8")).area, "beta");
  });

  it("renders a source and an area that hold a colon so the front matter parses as YAML", async () => {
    const destination = await createDestination();
    const item = createItem({ source: "plan skill: step 2", area: "review: code" });

    const result = await fileFeedback(item, destination);

    const text = await readFile(result.path, "utf8");
    const fields = parseYaml(text.slice(4, text.indexOf("\n---", 4)));
    assert.deepEqual(fields, {
      title: item.title,
      date: item.date,
      source: "plan skill: step 2",
      area: "review: code",
      severity: item.severity,
    });
  });

  it("files an item whose title and area hold a quote or a backslash once, appending to the same item", async () => {
    const destination = await createDestination();
    const item = createItem({ title: 'error "EPERM" on write at C:\\src\\lib', area: 'review "code"' });

    const first = await fileFeedback(item, destination);
    const second = await fileFeedback(item, destination);

    assert.deepEqual(await itemFiles(destination.path), [
      "2026-05-01-review-code-error-eperm-on-write-at-c-src-lib.md",
    ]);
    assert.equal(second.path, first.path);
    assert.equal(second.created, false);
    const text = await readFile(first.path, "utf8");
    const fields = parseYaml(text.slice(4, text.indexOf("\n---", 4)));
    assert.equal(fields.title, 'error "EPERM" on write at C:\\src\\lib');
    assert.equal(fields.area, 'review "code"');
    assert.equal(text.match(/filed again/g)?.length, 1);
  });

  it("escapes a line break in a title so the front matter parses as YAML and a repeat filing appends", async () => {
    const destination = await createDestination();
    const item = createItem({ title: "two\nlines" });

    const first = await fileFeedback(item, destination);
    const second = await fileFeedback(item, destination);

    const text = await readFile(first.path, "utf8");
    const fields = parseYaml(text.slice(4, text.indexOf("\n---", 4)));
    assert.equal(fields.title, "two\nlines");
    assert.deepEqual(await itemFiles(destination.path), ["2026-05-01-feedback-two-lines.md"]);
    assert.equal(second.created, false);
    assert.equal(text.match(/filed again/g)?.length, 1);
  });

  it("refuses to record a recurrence in an item with no Evidence section and leaves it as it was", async () => {
    const destination = await createDestination();
    const existing = join(destination.path, "2026-05-01-feedback-an-item-without-evidence.md");
    const text = [
      "---",
      'title: "An item without an Evidence section"',
      "date: 2026-05-01T10:00:00Z",
      "source: cli",
      "area: feedback",
      "severity: medium",
      "---",
      "",
      "## What happened",
      "",
      "The read failed.",
      "",
      "## Proposed change",
      "",
      "Name it.",
      "",
    ].join("\n");
    await writeFile(existing, text);

    await assert.rejects(
      fileFeedback(createItem({ title: "An item without an Evidence section", date: "2026-06-02T09:30:00Z" }), destination),
      /no "## Evidence" section/,
    );

    assert.deepEqual(await itemFiles(destination.path), ["2026-05-01-feedback-an-item-without-evidence.md"]);
    assert.equal(await readFile(existing, "utf8"), text);
  });

  it("files an item when no network module resolves and no network function exists", async () => {
    const destination = await createDestination();

    const result = await fileFeedbackWithoutNetwork(createItem(), destination.path);

    assert.equal(result.exitCode, 0, result.stderr);
    assert.equal(dirname(result.stdout), destination.path);
    assert.equal(frontMatter(await readFile(result.stdout, "utf8")).area, "feedback");
  });
});

// ─── the command, from a staged install outside the checkout ──────────────────

/** The staged CLI, in the layout `package.json` `files` ships. @returns {Promise<string>} */
async function stageInstall() {
  const root = await tempRoot.createWorkspace();
  const packageRoot = join(root, "package");
  for (const dir of ["bin", "lib", "scripts", "skills"]) {
    await cp(join(REPO_ROOT, dir), join(packageRoot, dir), { recursive: true });
  }
  await writeFile(join(packageRoot, "package.json"), JSON.stringify({ name: "agent-cortex", version: "0.0.0-staged" }));
  return join(packageRoot, "bin", "agent-cortex.mjs");
}

/**
 * The staged CLI, built once for the file by the `before()` hook below.
 *
 * Staging belongs in a hook, not in a module-scope `await`. Node starts running a
 * file's registered tests while the module is still evaluating, so a module-scope
 * `await` that follows a `describe` lets those tests finish — and lets the file-level
 * cleanup in `createTempRoot` remove the temp root — while the copy is still in
 * flight, which deletes the install the later cases run. A root-level hook always
 * runs before every test and every `after()` hook in the file, so the install exists
 * before anything can use it or remove it.
 * @type {string | null}
 */
let stagedCli = null;

before(async () => {
  stagedCli = await stageInstall();
});

/**
 * The staged CLI, once the file's `before()` hook has built it.
 * @returns {string}
 */
function cliPath() {
  if (stagedCli === null) throw new Error("the staged CLI is missing: the file's before() hook did not run");
  return stagedCli;
}

/**
 * Run the staged CLI.
 * @param {string[]} args
 * @param {{ env?: Record<string, string>, stdin?: string }} [options]
 * @returns {Promise<{ exitCode: number, stdout: string, stderr: string }>}
 */
function runCli(args, { env = {}, stdin } = {}) {
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [cliPath(), ...args],
      { env: { ...process.env, ...env } },
      (error, stdout, stderr) => {
        resolve({ exitCode: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr });
      },
    );
    child.stdin?.end(stdin ?? "");
  });
}

/** A temp home and the env that points the command at it. @returns {Promise<{ home: string, env: Record<string, string> }>} */
async function createHome() {
  const home = await tempRoot.createWorkspace();
  return { home, env: { HOME: home } };
}

describe("ctx feedback", () => {
  it("writes one item from an argument and prints the path it wrote", async () => {
    const { env } = await createHome();
    const destination = await tempRoot.createWorkspace();
    const message = "## What happened\n\nThe read failed.\n\n## Evidence\n\n`a/path.md`.\n\n## Proposed change\n\nName it.";

    const result = await runCli(["feedback", "--area", "feedback", message], {
      env: { ...env, AGENT_CORTEX_FEEDBACK_DEST: `dir:${destination}` },
    });

    assert.equal(result.exitCode, 0, result.stderr);
    const files = await itemFiles(destination);
    assert.equal(files.length, 1);
    assert.ok(result.stdout.includes(join(destination, files[0])));
    const text = await readFile(join(destination, files[0]), "utf8");
    assert.equal(frontMatter(text).area, "feedback");
    assert.equal(frontMatter(text).title, "The read failed.");
    assert.match(text, /## Proposed change\n\nName it\./);
  });

  it("writes the same item from stdin as from an argument", async () => {
    const { env } = await createHome();
    const fromArgument = await tempRoot.createWorkspace();
    const fromStdin = await tempRoot.createWorkspace();
    const message = "## What happened\n\nThe read failed.\n\n## Evidence\n\n`a/path.md`.\n\n## Proposed change\n\nName it.";

    const argumentRun = await runCli(["feedback", message], {
      env: { ...env, AGENT_CORTEX_FEEDBACK_DEST: `dir:${fromArgument}` },
    });
    const stdinRun = await runCli(["feedback"], {
      env: { ...env, AGENT_CORTEX_FEEDBACK_DEST: `dir:${fromStdin}` },
      stdin: message,
    });

    assert.equal(argumentRun.exitCode, 0, argumentRun.stderr);
    assert.equal(stdinRun.exitCode, 0, stdinRun.stderr);
    const [argumentFile] = await itemFiles(fromArgument);
    const [stdinFile] = await itemFiles(fromStdin);
    assert.equal(stdinFile, argumentFile);
    // The filing time is the only field the two runs may differ in.
    const withoutDate = (/** @type {string} */ text) => text.replace(/^date: .*$/m, "");
    assert.equal(
      withoutDate(await readFile(join(fromStdin, stdinFile), "utf8")),
      withoutDate(await readFile(join(fromArgument, argumentFile), "utf8")),
    );
  });

  it("renders the item and writes nothing with --dry-run", async () => {
    const { env } = await createHome();
    const destination = join(await tempRoot.createWorkspace(), "feedback");

    const result = await runCli(["feedback", "--dry-run", "--title", "A title", "## What happened\n\nIt broke."], {
      env: { ...env, AGENT_CORTEX_FEEDBACK_DEST: `dir:${destination}` },
    });

    assert.equal(result.exitCode, 0, result.stderr);
    assert.match(result.stdout, /^---\ntitle: "A title"/);
    assert.match(result.stdout, /## What happened\n\nIt broke\./);
    assert.deepEqual(await itemFiles(destination), []);
  });

  it("files into --dir for that run instead of the configured destination", async () => {
    const { env } = await createHome();
    const configured = await tempRoot.createWorkspace();
    const override = await tempRoot.createWorkspace();

    const result = await runCli(["feedback", "--dir", override, "## What happened\n\nIt broke."], {
      env: { ...env, AGENT_CORTEX_FEEDBACK_DEST: `dir:${configured}` },
    });

    assert.equal(result.exitCode, 0, result.stderr);
    assert.deepEqual(await itemFiles(configured), []);
    assert.equal((await itemFiles(override)).length, 1);
  });

  it("exits non-zero and names the setting when the destination is an issue", async () => {
    const { env } = await createHome();

    const result = await runCli(["feedback", "## What happened\n\nIt broke."], {
      env: { ...env, AGENT_CORTEX_FEEDBACK_DEST: "issues:jaybeeuu/agent-cortex" },
    });

    assert.notEqual(result.exitCode, 0);
    assert.match(result.stderr, /AGENT_CORTEX_FEEDBACK_DEST/);
    assert.match(result.stderr, /published record/);
  });

  it("prints usage and exits non-zero with no message and no stdin", async () => {
    const { env } = await createHome();

    const result = await runCli(["feedback"], { env });

    assert.notEqual(result.exitCode, 0);
    assert.match(result.stderr, /Usage: agent-cortex feedback/);
  });

  it("exits non-zero and files into no other directory when the configured destination is a file", async () => {
    const { home, env } = await createHome();
    const destination = await tempRoot.createWorkspace();
    const filePath = join(destination, "feedback.json");
    await writeFile(filePath, "{}");

    const result = await runCli(["feedback", "## What happened\n\nIt broke."], {
      env: { ...env, AGENT_CORTEX_FEEDBACK_DEST: `dir:${filePath}` },
    });

    assert.notEqual(result.exitCode, 0);
    assert.ok(result.stderr.includes(filePath), `the refusal names the path: ${result.stderr}`);
    assert.deepEqual(await itemFiles(join(home, ".agent-cortex", "feedback")), []);
  });

  it("exits non-zero, naming the path, when the destination directory is not writable", async (t) => {
    if (process.getuid?.() === 0) return t.skip("a privileged user writes into a directory with mode 0555");
    const { env } = await createHome();
    const destination = await tempRoot.createWorkspace();
    await chmod(destination, 0o555);

    try {
      const result = await runCli(["feedback", "## What happened\n\nIt broke."], {
        env: { ...env, AGENT_CORTEX_FEEDBACK_DEST: `dir:${destination}` },
      });

      assert.notEqual(result.exitCode, 0);
      assert.ok(result.stderr.includes(destination), `the refusal names the path it cannot write: ${result.stderr}`);
      assert.match(result.stderr, /EACCES|EPERM/);
      assert.deepEqual(await itemFiles(destination), []);
    } finally {
      await chmod(destination, 0o755);
    }
  });

  it("exits non-zero, naming the config path, when the config file is a directory that cannot be read", async () => {
    const { home, env } = await createHome();
    const configPath = join(home, ".agent-cortex", "feedback.json");
    await mkdir(configPath, { recursive: true });

    const result = await runCli(["feedback", "## What happened\n\nIt broke."], { env });

    assert.notEqual(result.exitCode, 0);
    assert.ok(result.stderr.includes(configPath), `the refusal names the config path: ${result.stderr}`);
    const filed = (await readdir(home, { recursive: true })).filter((name) => name.endsWith(".md"));
    assert.deepEqual(filed, []);
  });

  it("defaults area to general, severity to low and source to cli", async () => {
    const { env } = await createHome();
    const destination = await tempRoot.createWorkspace();

    const result = await runCli(["feedback", "## What happened\n\nIt broke."], {
      env: { ...env, AGENT_CORTEX_FEEDBACK_DEST: `dir:${destination}` },
    });

    assert.equal(result.exitCode, 0, result.stderr);
    const [name] = await itemFiles(destination);
    const fields = frontMatter(await readFile(join(destination, name), "utf8"));
    assert.equal(fields.area, "general");
    assert.equal(fields.severity, "low");
    assert.equal(fields.source, "cli");
  });

  it("exits non-zero and writes nothing when an option is unknown", async () => {
    const { env } = await createHome();
    const destination = await tempRoot.createWorkspace();

    const result = await runCli(["feedback", "--bogus", "x", "## What happened\n\nIt broke."], {
      env: { ...env, AGENT_CORTEX_FEEDBACK_DEST: `dir:${destination}` },
    });

    assert.notEqual(result.exitCode, 0);
    assert.match(result.stderr, /Unknown option "--bogus"/);
    assert.deepEqual(await itemFiles(destination), []);
  });

  it("refuses an unknown severity before writing", async () => {
    const { env } = await createHome();
    const destination = await tempRoot.createWorkspace();

    const result = await runCli(["feedback", "--severity", "urgent", "## What happened\n\nIt broke."], {
      env: { ...env, AGENT_CORTEX_FEEDBACK_DEST: `dir:${destination}` },
    });

    assert.notEqual(result.exitCode, 0);
    assert.match(result.stderr, /low, medium/);
    assert.deepEqual(await itemFiles(destination), []);
  });
});
