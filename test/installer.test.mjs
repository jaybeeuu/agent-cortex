// Integration tests for `agent-cortex install claude`: the install-time
// generator that materialises the Claude Code plugin. The default target is a
// home-scoped directory (~/.agent-cortex/claude, overridable via HOME for
// tests); all tests install into workspaces under a per-process temp root that
// a file-level after() hook removes, so a failing test cannot leave one behind.
// The real ~/.agent-cortex and the repo's canonical sources (agents/, skills/,
// claude-extras/, hooks/claude/) are never touched.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  mkdir,
  writeFile,
  chmod,
  rm,
  readFile,
  readdir,
  stat,
  lstat,
  readlink,
  symlink,
} from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";
import { installClaude } from "../bin/installers/claude.mjs";
import { composeAgent, loadTokenMap, substituteTokens } from "../scripts/lib/compose-agent.mjs";
import { makeFakeClaude, registrationActions } from "./helpers/fake-claude.mjs";
import { createTempRoot } from "./helpers/temp-root.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const CLI_PATH = join(ROOT, "bin", "agent-cortex.mjs");

/** A generated hooks.json: hook groups keyed by Claude Code event name. Each group
 * carries an optional exact-string matcher over the event's sub-type.
 * @typedef {{ hooks: Record<string, Array<{ matcher: string, hooks: Array<{ command: string }> }>> }} HooksJson */

/** True when a path exists (stat succeeds).
 * @param {string} p
 * @returns {Promise<boolean>} */
async function pathExists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

/** Run the CLI; optionally pass a custom env (e.g. a fake HOME).
 * @param {string[]} args
 * @param {Record<string, string | undefined>} [env]
 * @returns {Promise<{ exitCode: number, stdout: string, stderr: string }>} */
function runCli(args, env = {}) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CLI_PATH, ...args],
      { env: { ...process.env, ...env } },
      (error, stdout, stderr) => {
        resolve({ exitCode: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr });
      },
    );
  });
}

/** One temp root per file, removed by the file-level `after()` hook that
 * `createTempRoot` registers. Cleanup therefore happens even when a test throws
 * before its own `finally`, and each workspace is a distinct subdirectory of the
 * root so tests in this file cannot collide. */
const tempRoot = createTempRoot("agent-cortex-installer-");

/** A fresh workspace under the file's shared temp root.
 * @returns {Promise<string>} */
async function makeTmp() {
  return await tempRoot.createWorkspace();
}

/** A minimal package root the Claude generator can materialise from: the
 * package.json under test plus empty agents/ and skills/ trees. The fields the
 * case cares about (e.g. `repository`) pass through `pkg`; everything else
 * takes an incidental default.
 * @param {Record<string, unknown>} [pkg]
 * @returns {Promise<string>} */
async function makePackageRoot(pkg = {}) {
  const root = await makeTmp();
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({ name: "agent-cortex", version: "1.2.3", license: "MIT", ...pkg }),
  );
  await writeFile(
    join(root, "token-map.json"),
    JSON.stringify({ capabilities: {}, paths: { plugin_root: { claude: "PLUGIN_ROOT" } } }),
  );
  await mkdir(join(root, "agents"));
  await mkdir(join(root, "skills"));
  return root;
}

/** Materialise the plugin from `root` and return its generated manifest.
 * @param {string} root
 * @returns {Promise<Record<string, unknown>>} */
async function generatePluginManifest(root) {
  const out = join(root, "out");
  await installClaude({ root, output: out });
  return JSON.parse(await readFile(join(out, ".claude-plugin", "plugin.json"), "utf-8"));
}

/** A snapshot entry: `[relative path, kind]`, plus content or link target when the
 * entry is a file or a symlink.
 * @typedef {[string, string] | [string, string, string]} SnapshotEntry */

/** Deterministic snapshot of a generated tree: kind, and for files/symlinks
 * their byte content / link target.
 * @param {string} dir
 * @returns {Promise<SnapshotEntry[]>} */
async function snapshot(dir) {
  /** @type {SnapshotEntry[]} */
  const entries = [];
  /** @param {string} p */
  const walk = async (p) => {
    for (const e of (await readdir(p, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(p, e.name);
      const rel = relative(dir, full);
      if (e.isSymbolicLink()) entries.push([rel, "link", await readlink(full)]);
      else if (e.isDirectory()) {
        entries.push([rel, "dir"]);
        await walk(full);
      } else entries.push([rel, "file", await readFile(full, "utf-8")]);
    }
  };
  await walk(dir);
  return entries;
}

/** Relative paths of every file below `dir`, empty when it does not exist.
 * @param {string} dir
 * @returns {Promise<string[]>} */
async function listFiles(dir) {
  if (!(await pathExists(dir))) return [];
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(p)).map((f) => join(entry.name, f)));
    else out.push(entry.name);
  }
  return out;
}

/** Set the idle watch's forked name aside, so a comparison of the harness-neutral
 * agent body is not tied to which mechanism each harness supplies. The fork
 * itself is proved in `ralph-idle-watch-render.test.mjs`.
 * @param {string} text
 * @returns {string} */
function normaliseIdleWatch(text) {
  return text.replace(/\bidle_watch\b|\bScheduleWakeup\b/g, "<IDLE_WATCH>");
}

/** A minimal install root whose token-map.json holds `capabilities` and whose
 * single agent authors its tool set in tools.json — the fixture seam for the
 * installer's translation of an authored tool set through the claude column.
 * @param {{ capabilities: Record<string, unknown>, tools: string[] }} spec
 * @returns {Promise<{ root: string, output: string }>} */
async function claudeToolFixture({ capabilities, tools }) {
  const root = await makeTmp();
  await mkdir(join(root, "agents", "translator", "claude"), { recursive: true });
  await mkdir(join(root, "skills"), { recursive: true });
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "agent-cortex", version: "1.2.3" }));
  await writeFile(join(root, "token-map.json"), JSON.stringify({ capabilities, paths: {} }));
  await writeFile(join(root, "agents", "translator", "agent.md"), "Body.\n");
  await writeFile(
    join(root, "agents", "translator", "claude", "frontmatter.json"),
    JSON.stringify({ name: "agent-cortex:translator", description: "Translates." }),
  );
  await writeFile(join(root, "agents", "translator", "tools.json"), JSON.stringify({ tools, skills: [] }));
  return { root, output: join(root, "out") };
}

describe("install claude", () => {
  it("translates an authored tool list through token-map.json's claude column", async () => {
    const { root, output } = await claudeToolFixture({
      capabilities: {
        bash: { claude: { name: "Bash", type: "tool" }, pi: { name: "bash", type: "tool" } },
        read_agent: { claude: null, pi: { name: "read_agent", type: "tool" } },
      },
      tools: ["bash", "read_agent", "SendMessage"],
    });

    await installClaude({ root, output });

    // "bash" becomes the name the claude column binds (not pi's "bash", and not
    // the key itself), the null claude binding is omitted, and a name the map
    // does not key passes through as a native Claude Code tool.
    const rendered = await readFile(join(output, "agents", "translator.md"), "utf-8");
    assert.match(rendered, /^tools: Bash, SendMessage$/m);
  });

  it("refuses an authored capability the harness exposes as a command", async () => {
    const { root, output } = await claudeToolFixture({
      capabilities: {
        flush_window: {
          claude: { name: "/clear", type: "command" },
          pi: { name: "request_flush", type: "tool" },
        },
      },
      tools: ["flush_window"],
    });

    // A command is not model-callable, so translating it into the tool list
    // would hand Claude Code a name it cannot call.
    await assert.rejects(
      installClaude({ root, output }),
      /capability "flush_window" is a claude command \(\/clear\) and cannot appear in a tool list/,
    );
  });

  it("composes agents from the composable sources (claude names, no tokens)", async () => {
    const out = await makeTmp();
    const { exitCode } = await runCli(["install", "claude", "--output", out]);
    assert.equal(exitCode, 0);

    const plan = await readFile(join(out, "agents", "plan.md"), "utf-8");
    assert.match(plan, /^---\n# GENERATED from agents\/plan\//);
    // provenance names the shared installer (no build-time script), so the
    // committed subtree can only come from the install-time generator.
    assert.match(plan, /bin\/installers\/claude\.mjs/);
    assert.doesNotMatch(plan, /build-claude-agents/);
    assert.match(plan, /\nname: plan\n/);
    assert.doesNotMatch(plan, /\{\{(CAPABILITY|PATH|SECTION):/);

    const ralphPlan = await readFile(join(out, "agents", "ralph-plan.md"), "utf-8");
    assert.match(ralphPlan, /^---\n# GENERATED from agents\/ralph-plan\//);
    assert.match(ralphPlan, /\nname: ralph-plan\n/);
  });

  it("composes guppi with no tools line, so Claude Code inherits every tool", async () => {
    const out = await makeTmp();
    const { exitCode } = await runCli(["install", "claude", "--output", out]);
    assert.equal(exitCode, 0);

    // agents/guppi/tools.json authors ["*"]. Claude Code reads an
    // absent tools key as every tool; a literal `*` names no Claude Code tool.
    const guppi = await readFile(join(out, "agents", "guppi.md"), "utf-8");
    assert.doesNotMatch(guppi, /^tools:/m, "no tools line for the all-tools sentinel");

    // Every other agent keeps its explicit list, and no render leaks a literal *.
    const names = (await readdir(join(out, "agents"))).filter((f) => f.endsWith(".md"));
    assert.ok(names.includes("plan.md"));
    for (const name of names) {
      const content = await readFile(join(out, "agents", name), "utf-8");
      assert.doesNotMatch(content, /^tools: .*\*/m, `no literal * in ${name}'s tools scalar`);
      if (name !== "guppi.md") assert.match(content, /^tools: \S/m, `${name} keeps its tools line`);
    }
  });

  it("composes ralph from agents/ralph/ instead of a native copy", async () => {
    const out = await makeTmp();
    const { exitCode } = await runCli(["install", "claude", "--output", out]);
    assert.equal(exitCode, 0);

    const ralph = await readFile(join(out, "agents", "ralph.md"), "utf-8");
    // provenance header + composed Claude frontmatter
    assert.match(ralph, /^---\n# GENERATED from agents\/ralph\/ /);
    assert.match(ralph, /\nname: ralph\n/);
    assert.match(ralph, /\ntools: Bash, Read, Grep, Glob, Skill, Task, SendMessage, ListAgents, TaskList, TaskGet, TaskStop, ScheduleWakeup\n/);
    // the harness-neutral body arrives with its wake section resolved
    assert.match(ralph, /^## Wake mechanism \(Claude Code — event-driven\)$/m);
    assert.doesNotMatch(ralph, /\{\{(CAPABILITY|PATH|SECTION):/);
  });

  it("composes one ralph body for both harnesses (modulo frontmatter and the wake section)", async () => {
    /** @type {Record<string, string>} */
    const stripped = {};
    const tokenMap = await loadTokenMap(ROOT);
    for (const harness of ["pi", "claude"]) {
      const { body } = await composeAgent(ROOT, "ralph", harness);
      // The authored section carries tokens, so expect the same substituted
      // form the composer renders.
      const authored = (await readFile(join(ROOT, "agents", "ralph", harness, "wake.md"), "utf-8")).trim();
      const wake = substituteTokens(authored, harness, tokenMap);
      assert.ok(body.includes(wake), `${harness} body carries its own wake section`);
      stripped[harness] = body.replace(wake, "").trim();
    }

    assert.equal(normaliseIdleWatch(stripped.claude), normaliseIdleWatch(stripped.pi), "claude shares the same body, not a divergent native copy");
    // Guard the strip itself: the wake sections are harness-specific, so they
    // must genuinely differ — otherwise the equality above proves less.
    const wakes = await Promise.all(
      ["pi", "claude"].map((h) => readFile(join(ROOT, "agents", "ralph", h, "wake.md"), "utf-8")),
    );
    assert.equal(new Set(wakes).size, 2, "each harness's wake section is distinct");
  });

  it("copies skill dirs flat with substituted tokens, no symlinks, including the ralph-coupled skills", async () => {
    const out = await makeTmp();
    const { exitCode, stdout } = await runCli(["install", "claude", "--output", out]);
    assert.equal(exitCode, 0);

    const skills = join(out, "skills");
    const names = await readdir(skills);
    assert.ok(names.includes("tdd"));
    assert.ok(names.includes("plan"));
    assert.ok(names.includes("ralph"));
    assert.ok(names.includes("run-pipeline-stage"));

    // the chore machinery ships with substituted tokens, not literal ones
    const ralphSkill = await readFile(join(skills, "ralph", "SKILL.md"), "utf-8");
    assert.match(ralphSkill, /run-pipeline-stage/);
    assert.doesNotMatch(ralphSkill, /\{\{CAPABILITY:|\{\{PATH:/);
    const stageSkill = await readFile(join(skills, "run-pipeline-stage", "SKILL.md"), "utf-8");
    assert.doesNotMatch(stageSkill, /\{\{CAPABILITY:|\{\{PATH:/);

    // skills are real directories (copies), not symlinks
    assert.ok((await stat(join(skills, "tdd"))).isDirectory());
    assert.ok(await pathExists(join(skills, "tdd", "SKILL.md")));
    assert.ok(!(await lstat(join(skills, "plan"))).isSymbolicLink());

    // no symlinks anywhere in the materialised tree
    for (const e of await snapshot(out)) {
      assert.notEqual(e[1], "link", `unexpected symlink in tree: ${e[0]}`);
    }

    // tokens substituted against the claude column
    const techDir = await readFile(join(skills, "technical-direction", "SKILL.md"), "utf-8");
    assert.ok(techDir.includes("using Grep, Read, and Glob"), "rg/view/glob mapped to Grep/Read/Glob");
    assert.ok(techDir.includes("via WebFetch"), "web_fetch mapped to WebFetch");
    assert.doesNotMatch(techDir, /\{\{CAPABILITY:/);

    // Skills avoid null-mapped tool tokens: a null mapping is dropped, which
    // leaves the sentence that named it broken (claude reports subagent results
    // inline, so there is no read_agent/wait_for_agents step to name). The
    // shipped sources must therefore stay harness-neutral in those spots.
    const design = await readFile(join(skills, "design-an-interface", "SKILL.md"), "utf-8");
    assert.ok(design.includes("with Task,"), "task mapped to Task");
    assert.doesNotMatch(design, /\{\{CAPABILITY:|read_agent/);
    assert.doesNotMatch(stdout, /has no claude mapping/, "no shipped skill uses a tool the claude column cannot map");
  });

  it("leaves no literal tokens in any installed skill markdown", async () => {
    const out = await makeTmp();
    await runCli(["install", "claude", "--output", out]);
    const files = (await listFiles(join(out, "skills"))).filter((f) => f.endsWith(".md"));
    assert.ok(files.length > 0);
    for (const f of files) {
      const content = await readFile(join(out, "skills", f), "utf-8");
      assert.doesNotMatch(content, /\{\{CAPABILITY:|\{\{PATH:/, `no literal tokens in skill ${f}`);
    }
  });

  it("rewrites cross-skill links so every relative link resolves once skills are flat", async () => {
    const out = await makeTmp();
    const { exitCode } = await runCli(["install", "claude", "--output", out]);
    assert.equal(exitCode, 0);

    const skills = join(out, "skills");
    const files = (await listFiles(skills)).filter((f) => f.endsWith(".md"));
    assert.ok(files.length > 0);
    const unresolved = [];
    for (const f of files) {
      const content = await readFile(join(skills, f), "utf-8");
      for (const [, target] of content.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(target)) continue;
        if (!(await pathExists(join(skills, dirname(f), target)))) unresolved.push(`${f} -> ${target}`);
      }
    }
    assert.deepEqual(unresolved, [], "flattening must not orphan an authored skill link");
  });

  it("copies hand-authored plugin extras (.mcp.json, scripts/) from the canonical claude-extras/ dir", async () => {
    const out = await makeTmp();
    await runCli(["install", "claude", "--output", out]);

    const mcp = await readFile(join(ROOT, "claude-extras", ".mcp.json"), "utf-8");
    assert.equal(await readFile(join(out, ".mcp.json"), "utf-8"), mcp);

    const statusline = await readFile(join(ROOT, "claude-extras", "scripts", "statusline-command.sh"), "utf-8");
    assert.equal(await readFile(join(out, "scripts", "statusline-command.sh"), "utf-8"), statusline);
  });

  it("copies hand-authored extras from claude-extras/ with executable bits preserved", async () => {
    // claude-extras/ is the canonical store for .mcp.json and scripts/ (the
    // committed claude/ subtree is retired); the installer ships them into the
    // output, keeping the executable bit, and never writes into the store.
    const root = await makeTmp();
    const out = join(root, "out");
    const extras = join(root, "claude-extras");
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({ name: "agent-cortex", version: "1.2.3", license: "MIT" }),
    );
    await writeFile(
      join(root, "token-map.json"),
      JSON.stringify({ capabilities: {}, paths: { plugin_root: { claude: "PLUGIN_ROOT" } } }),
    );
    await mkdir(join(root, "agents"));
    await mkdir(join(root, "skills"));
    await mkdir(join(extras, "scripts"), { recursive: true });
    await writeFile(join(extras, ".mcp.json"), JSON.stringify({ mcpServers: {} }, null, 2) + "\n");
    await writeFile(join(extras, "scripts", "statusline-command.sh"), "#!/bin/sh\necho status\n");
    await chmod(join(extras, "scripts", "statusline-command.sh"), 0o755);

    const result = await installClaude({ root, output: out });

    assert.deepEqual(result.handAuthored, [".mcp.json", "scripts/statusline-command.sh"]);
    assert.equal(
      await readFile(join(out, ".mcp.json"), "utf-8"),
      JSON.stringify({ mcpServers: {} }, null, 2) + "\n",
    );
    assert.equal(
      (await stat(join(out, "scripts", "statusline-command.sh"))).mode & 0o111,
      0o111,
      "executable bit survives the copy",
    );
    // the source store is never written to
    assert.deepStrictEqual((await readdir(extras)).sort(), [".mcp.json", "scripts"]);
  });

  it("generates plugin.json tracking the package version and referencing hooks.json", async () => {
    const out = await makeTmp();
    await runCli(["install", "claude", "--output", out]);
    const pkgVersion = JSON.parse(await readFile(join(ROOT, "package.json"), "utf-8")).version;
    const plugin = JSON.parse(await readFile(join(out, ".claude-plugin", "plugin.json"), "utf-8"));
    assert.equal(plugin.name, "agent-cortex");
    assert.equal(plugin.version, pkgVersion);
    assert.equal(plugin.hooks, "./hooks.json");
  });

  it("normalises npm's object repository to its url so Claude Code can load the manifest", async () => {
    // The shape that broke the published 2.2.0 install: npm's object form is not
    // a valid manifest value, and one invalid manifest hides every skill and
    // agent in the plugin.
    const root = await makePackageRoot({
      repository: { type: "git", url: "https://github.com/jaybeeuu/agent-cortex" },
    });
    try {
      const plugin = await generatePluginManifest(root);
      assert.equal(plugin.repository, "https://github.com/jaybeeuu/agent-cortex");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("falls back to the object repository's directory when it carries no url", async () => {
    const root = await makePackageRoot({ repository: { type: "git", directory: "packages/agent-cortex" } });
    try {
      const plugin = await generatePluginManifest(root);
      assert.equal(plugin.repository, "packages/agent-cortex");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("omits repository rather than emitting junk when package.json has no usable value", async () => {
    for (const repository of [undefined, 42]) {
      const root = await makePackageRoot({ repository });
      try {
        const plugin = await generatePluginManifest(root);
        assert.ok(!("repository" in plugin), `repository ${JSON.stringify(repository)} is omitted`);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }
  });

  it("generates hooks.json from the canonical hooks/claude/ source", async () => {
    const out = await makeTmp();
    await runCli(["install", "claude", "--output", out]);
    const source = JSON.parse(await readFile(join(ROOT, "hooks", "claude", "hooks.json"), "utf-8"));
    /** @type {HooksJson} */
    const installed = JSON.parse(await readFile(join(out, "hooks.json"), "utf-8"));
    assert.deepStrictEqual(installed, source);
    assert.ok(source.hooks.SessionStart);
  });

  it("matches the Notification hook only on documented notification types", async () => {
    // The Notification matcher is an exact-string list over `notification_type` —
    // there are no success/error types, so that matcher would never fire. Guard
    // against it recurring (see docs/claude-hooks.md for the documented type list).
    const out = await makeTmp();
    await runCli(["install", "claude", "--output", out]);
    /** @type {HooksJson} */
    const installed = JSON.parse(await readFile(join(out, "hooks.json"), "utf-8"));
    const matcher = installed.hooks.Notification.flatMap((g) => g.hooks).length
      ? installed.hooks.Notification[0].matcher
      : "";
    const documented = new Set([
      "permission_prompt",
      "idle_prompt",
      "auth_success",
      "elicitation_dialog",
      "elicitation_url_dialog",
      "elicitation_complete",
      "elicitation_response",
      "agent_needs_input",
      "agent_completed",
      "quota_auto_resume_fired",
      "quota_auto_resume_stale",
      "quota_auto_resume_disabled",
    ]);
    const types = matcher ? matcher.split("|") : [];
    assert.ok(types.length > 0, "Notification hook should list at least one matcher type");
    for (const t of types) {
      assert.ok(documented.has(t), `Notification matcher references unknown type "${t}"`);
    }
  });

  it("bundles hook support scripts into hooks/ and references them via the plugin root", async () => {
    const out = await makeTmp();
    await runCli(["install", "claude", "--output", out]);

    const canonical = await readFile(join(ROOT, "hooks", "claude", "scripts", "notify.mjs"), "utf-8");
    const bundled = await readFile(join(out, "hooks", "scripts", "notify.mjs"), "utf-8");
    assert.equal(bundled, canonical);

    /** @type {HooksJson} */
    const installed = JSON.parse(await readFile(join(out, "hooks.json"), "utf-8"));
    const notify = installed.hooks.Notification.flatMap((g) => g.hooks)
      .filter((h) => h.command?.includes("notify.mjs"));
    assert.ok(notify.length === 1, "hooks.json should reference the notification script");
    assert.match(notify[0].command, /^node "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/scripts\/notify\.mjs"$/);
  });

  it("is deterministic across repeated installs into the same output", async () => {
    const out = await makeTmp();
    await runCli(["install", "claude", "--output", out]);
    const first = await snapshot(out);
    await runCli(["install", "claude", "--output", out]);
    assert.deepStrictEqual(await snapshot(out), first);
  });

  it("--dry-run reports the plan (copied skills, output target) without writing anything", async () => {
    const out = await makeTmp();
    const { exitCode, stdout } = await runCli(["install", "claude", "--output", out, "--dry-run"]);
    assert.equal(exitCode, 0);
    assert.ok(/would/i.test(stdout));
    assert.ok(/copied/i.test(stdout), "dry-run should describe skills as copied, not symlinked");
    assert.ok(stdout.includes(out), "dry-run should name the output target");
    assert.equal(await pathExists(join(out, "agents")), false);
    assert.equal(await pathExists(join(out, "skills")), false);
    assert.equal(await pathExists(join(out, ".claude-plugin")), false);
  });

  it("leaves the canonical sources untouched (no generated claude/ output)", async () => {
    const out = await makeTmp();
    const beforeExtras = (await readdir(join(ROOT, "claude-extras"))).sort();
    const beforeExtrasScripts = (await readdir(join(ROOT, "claude-extras", "scripts"))).sort();
    await runCli(["install", "claude", "--output", out]);
    // the committed claude/ store carries only the settings template — the
    // generated plugin subtree (agents/, skills/, .claude-plugin/, hooks.json)
    // is never committed, and installs never write into the canonical sources
    assert.deepStrictEqual((await readdir(join(ROOT, "claude"))).sort(), ["settings.json"]);
    assert.deepStrictEqual((await readdir(join(ROOT, "claude-extras"))).sort(), beforeExtras);
    assert.deepStrictEqual((await readdir(join(ROOT, "claude-extras", "scripts"))).sort(), beforeExtrasScripts);
  });

  it("plain install materialises into ~/.agent-cortex/claude with a marketplace manifest and drives the claude plugin CLI", async () => {
    const fakeHome = await makeTmp();
    const fakeBin = await makeTmp();
    const fake = await makeFakeClaude(fakeBin);
    const env = { HOME: fakeHome, PATH: `${fakeBin}:${process.env.PATH}` };

    const { exitCode, stdout } = await runCli(["install", "claude"], env);
    assert.equal(exitCode, 0);

    const pluginDir = join(fakeHome, ".agent-cortex", "claude");
    // plugin materialised into the home install root
    assert.ok(await pathExists(join(pluginDir, "skills", "tdd", "SKILL.md")), "skill copied into home plugin");
    assert.ok((await stat(join(pluginDir, "skills", "tdd"))).isDirectory(), "home skills are copies, not symlinks");
    // hand-authored extras shipped into the home plugin
    assert.equal(
      await readFile(join(pluginDir, ".mcp.json"), "utf-8"),
      await readFile(join(ROOT, "claude-extras", ".mcp.json"), "utf-8"),
    );

    // marketplace manifest at the home root exposes ./claude
    const marketPath = join(fakeHome, ".agent-cortex", ".claude-plugin", "marketplace.json");
    const market = JSON.parse(await readFile(marketPath, "utf-8"));
    assert.equal(market.name, "jaybeeuu");
    assert.deepStrictEqual(market.plugins, [
      {
        name: "agent-cortex",
        source: "./claude",
        description: "Personal Claude Code plugin with custom agents and skills",
      },
    ]);

    // registration drove the claude plugin CLI against the home install root:
    // fresh state → marketplace add + plugin install (state queries and the
    // availability probe are not registration actions).
    const calls = (await readFile(fake.log, "utf-8")).trim().split("\n");
    assert.deepEqual(registrationActions(calls), [
      `plugin marketplace add ${join(fakeHome, ".agent-cortex")}`,
      "plugin install agent-cortex@jaybeeuu -y",
    ]);
    assert.ok(stdout.includes("Registering plugin"), "CLI reports registration");

    // the default install also materialises ~/.claude/settings.json from the
    // committed template, owning only the two declared keys
    const settings = JSON.parse(await readFile(join(fakeHome, ".claude", "settings.json"), "utf-8"));
    assert.deepEqual(Object.keys(settings).sort(), ["enabledPlugins", "extraKnownMarketplaces"]);
  });

  it("re-running a plain install is the update path: no marketplace re-add, no double-install", async () => {
    const fakeHome = await makeTmp();
    const fakeBin = await makeTmp();
    const fake = await makeFakeClaude(fakeBin);
    const env = { HOME: fakeHome, PATH: `${fakeBin}:${process.env.PATH}` };
    const allCalls = async () => (await readFile(fake.log, "utf-8")).trim().split("\n").filter(Boolean);

    const first = await runCli(["install", "claude"], env);
    assert.equal(first.exitCode, 0);
    assert.deepEqual(registrationActions(await allCalls()), [
      `plugin marketplace add ${join(fakeHome, ".agent-cortex")}`,
      "plugin install agent-cortex@jaybeeuu -y",
    ]);
    const run1End = (await allCalls()).length;

    // Second run: marketplace registered, plugin at the materialised version →
    // marketplace update only — the documented no-op update path.
    const second = await runCli(["install", "claude"], env);
    assert.equal(second.exitCode, 0);
    assert.deepEqual(registrationActions((await allCalls()).slice(run1End)), [
      "plugin marketplace update jaybeeuu",
    ]);

    // Across both runs the marketplace was added exactly once and the plugin
    // installed exactly once (idempotent — no re-add, no double-install).
    const all = registrationActions(await allCalls());
    assert.equal(all.filter((c) => c.startsWith("plugin marketplace add")).length, 1);
    assert.equal(all.filter((c) => c === "plugin install agent-cortex@jaybeeuu -y").length, 1);
  });

  it("a same-version re-install keeps the enabledPlugins entry Claude Code wrote", async () => {
    // The reproduction from the bug: install, enable the plugin in Claude Code,
    // re-run the installer at the same version. The entry must survive, or the
    // plugin stays installed but disabled while every command exits 0.
    const fakeHome = await makeTmp();
    const fakeBin = await makeTmp();
    await makeFakeClaude(fakeBin);
    const env = { HOME: fakeHome, PATH: `${fakeBin}:${process.env.PATH}` };
    const settingsPath = join(fakeHome, ".claude", "settings.json");

    const first = await runCli(["install", "claude"], env);
    assert.equal(first.exitCode, 0);
    // What Claude Code writes into the user's settings when the plugin is enabled.
    const settings = JSON.parse(await readFile(settingsPath, "utf-8"));
    settings.enabledPlugins = { "agent-cortex@jaybeeuu": true };
    await writeFile(settingsPath, JSON.stringify(settings, null, 2) + "\n");

    const second = await runCli(["install", "claude"], env);
    assert.equal(second.exitCode, 0);
    const after = JSON.parse(await readFile(settingsPath, "utf-8"));
    assert.deepEqual(after.enabledPlugins, { "agent-cortex@jaybeeuu": true });
  });

  it("warns with manual commands when the claude CLI is missing; --require-register fails the run", async () => {
    const fakeHome = await makeTmp();
    const env = { HOME: fakeHome, PATH: "/nonexistent" };

    // Default: warn-only — the plugin is materialised, exit 0, manual
    // registration commands printed for the user to run.
    const warned = await runCli(["install", "claude"], env);
    assert.equal(warned.exitCode, 0, "missing claude CLI is warn-only by default");
    assert.match(warned.stderr, /NOT registered/);
    assert.match(warned.stderr, /claude plugin marketplace add /);
    assert.match(warned.stderr, /claude plugin install agent-cortex@jaybeeuu -y/);
    // The plugin itself is still materialised into the fake home.
    assert.ok(await pathExists(join(fakeHome, ".agent-cortex", "claude", "skills", "tdd", "SKILL.md")));

    // --require-register escalates the same failure to a non-zero exit.
    const required = await runCli(["install", "claude", "--require-register"], env);
    assert.equal(required.exitCode, 1);
    assert.match(required.stderr, /require-register/);
  });

  it("plain --dry-run prints the home target and copied-skill plan without writing", async () => {
    const fakeHome = await makeTmp();
    const fakeBin = await makeTmp();
    await makeFakeClaude(fakeBin);
    const env = { HOME: fakeHome, PATH: `${fakeBin}:${process.env.PATH}` };

    const { exitCode, stdout } = await runCli(["install", "claude", "--dry-run"], env);
    assert.equal(exitCode, 0);
    assert.ok(stdout.includes(join(fakeHome, ".agent-cortex", "claude")), "dry-run names the home target");
    assert.ok(stdout.includes(join(fakeHome, ".claude", "settings.json")), "dry-run names the settings target");
    assert.ok(/copied/i.test(stdout), "dry-run describes copied skills");
    assert.equal(await pathExists(join(fakeHome, ".agent-cortex")), false, "nothing written in dry-run");
    assert.equal(await pathExists(join(fakeHome, ".claude")), false, "no settings written in dry-run");
  });

  it("--output stays generate-only and never touches ~/.claude/settings.json", async () => {
    const fakeHome = await makeTmp();
    const out = await makeTmp();
    try {
      const { exitCode } = await runCli(["install", "claude", "--output", out], { HOME: fakeHome });
      assert.equal(exitCode, 0);
      assert.ok(await pathExists(join(out, ".claude-plugin", "plugin.json")), "plugin subtree still generated");
      assert.equal(await pathExists(join(fakeHome, ".claude")), false, "no user settings written by --output");
    } finally {
      await rm(fakeHome, { recursive: true, force: true });
      await rm(out, { recursive: true, force: true });
    }
  });

  it("omits the tools line for a whitespace-padded all-tools sentinel", async () => {
    const fixture = await makeTmp();
    try {
      await mkdir(join(fixture, "agents", "padded", "claude"), { recursive: true });
      await mkdir(join(fixture, "skills"), { recursive: true });
      await writeFile(join(fixture, "package.json"), JSON.stringify({ name: "agent-cortex", version: "1.2.3" }));
      await writeFile(join(fixture, "token-map.json"), JSON.stringify({ capabilities: {}, paths: {} }));
      await writeFile(join(fixture, "agents", "padded", "agent.md"), "Body.\n");
      await writeFile(
        join(fixture, "agents", "padded", "claude", "frontmatter.json"),
        JSON.stringify({ name: "agent-cortex:padded", description: "Padded." }),
      );
      await writeFile(
        join(fixture, "agents", "padded", "tools.json"),
        JSON.stringify({ tools: ["* "], skills: [] }),
      );

      await installClaude({ root: fixture, output: join(fixture, "out") });

      // Claude Code's tools field takes exact names, so the padded sentinel must
      // not survive as one: the installer trims it to the sentinel and omits the
      // line, the same way it does for ["*"] and the same way agent-modes reads
      // it at runtime.
      const rendered = await readFile(join(fixture, "out", "agents", "padded.md"), "utf-8");
      assert.doesNotMatch(rendered, /^tools:/m);
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it("rejects token-map.json versions newer than the implemented contract", async () => {
    const fixture = await makeTmp();
    try {
      await mkdir(join(fixture, "agents"), { recursive: true });
      await writeFile(
        join(fixture, "token-map.json"),
        JSON.stringify({ name: "fixture", version: 99, capabilities: {}, paths: {} }),
      );
      await assert.rejects(
        installClaude({ root: fixture, output: join(fixture, "out") }),
        /version 99/,
      );
      assert.equal(await pathExists(join(fixture, "out")), false, "nothing written when the contract is rejected");
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  });
});

// ─── installClaude — ~/.claude/settings.json ─────────────────────────────────

/** A claude/settings.json template carrying the two CLI-owned keys.
 * @param {Record<string, unknown>} [overrides]
 * @returns {Record<string, unknown>} */
function settingsTemplate(overrides = {}) {
  return { enabledPlugins: {}, extraKnownMarketplaces: {}, ...overrides };
}

/** A realistic personal ~/.claude/settings.json (keys the installer must never own).
 * @param {Record<string, unknown>} [overrides]
 * @returns {Record<string, unknown>} */
function personalSettings(overrides = {}) {
  return {
    permissions: { allow: ["Bash(pnpm test:*)"] },
    hooks: { SessionStart: [{ hooks: [{ type: "command", command: "echo personal" }] }] },
    env: { PERSONAL_FLAG: "1" },
    statusLine: { type: "command", command: "~/.claude/statusline.sh" },
    ...overrides,
  };
}

/** Minimal package root with a claude/settings.json template, enough for
 * installClaude to materialise the plugin subtree into a throwaway output.
 * @param {{ template?: Record<string, unknown> | null, settings?: Record<string, unknown> }} [options]
 * @returns {Promise<{ root: string, output: string, settingsPath: string, cleanup: () => Promise<void> }>} */
async function makeSettingsFixture({ template = settingsTemplate(), settings } = {}) {
  const root = await makeTmp();
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({ name: "agent-cortex", version: "1.2.3", license: "MIT" }),
  );
  await writeFile(
    join(root, "token-map.json"),
    JSON.stringify({ capabilities: {}, paths: { plugin_root: { claude: "PLUGIN_ROOT" } } }),
  );
  await mkdir(join(root, "agents"));
  await mkdir(join(root, "skills"));
  if (template !== null) {
    await mkdir(join(root, "claude"), { recursive: true });
    await writeFile(join(root, "claude", "settings.json"), JSON.stringify(template, null, 2) + "\n");
  }
  const output = join(root, "out");
  const settingsPath = join(root, "claude-home", "settings.json");
  if (settings !== undefined) {
    await mkdir(dirname(settingsPath), { recursive: true });
    await writeFile(settingsPath, JSON.stringify(settings, null, 2) + "\n");
  }
  return { root, output, settingsPath, cleanup: () => rm(root, { recursive: true, force: true }) };
}

describe("install claude — settings.json", () => {
  it("materialises a real settings.json carrying the CLI-owned keys from the committed template", async () => {
    const fx = await makeSettingsFixture({
      template: settingsTemplate({
        enabledPlugins: { "context7@claude-plugins-official": true },
        extraKnownMarketplaces: {
          "claude-plugins-official": { source: { source: "github", repo: "anthropics/claude-plugins" } },
        },
      }),
    });
    try {
      const result = await installClaude({ root: fx.root, output: fx.output, settingsPath: fx.settingsPath });

      assert.equal(result.settings?.path, fx.settingsPath);
      assert.equal(result.settings?.action, "written");
      assert.equal((await lstat(fx.settingsPath)).isSymbolicLink(), false, "settings.json is a real file");
      const settings = JSON.parse(await readFile(fx.settingsPath, "utf-8"));
      assert.deepEqual(settings.enabledPlugins, { "context7@claude-plugins-official": true });
      assert.deepEqual(settings.extraKnownMarketplaces, {
        "claude-plugins-official": { source: { source: "github", repo: "anthropics/claude-plugins" } },
      });
      assert.deepEqual(
        Object.keys(settings).sort(),
        ["enabledPlugins", "extraKnownMarketplaces"],
        "only the two CLI-owned keys are written",
      );
    } finally {
      await fx.cleanup();
    }
  });

  it("preserves personal and unknown keys on re-install (merge-keep-personal)", async () => {
    const fx = await makeSettingsFixture({
      template: settingsTemplate({
        theme: { name: "dark", accent: "blue" },
        enabledPlugins: { "team@official": true },
      }),
      settings: personalSettings({
        theme: { name: "light" },
        personalOnly: { nested: true },
      }),
    });
    try {
      await installClaude({ root: fx.root, output: fx.output, settingsPath: fx.settingsPath });
      const settings = JSON.parse(await readFile(fx.settingsPath, "utf-8"));

      assert.deepEqual(settings.permissions, { allow: ["Bash(pnpm test:*)"] });
      assert.deepEqual(settings.hooks, { SessionStart: [{ hooks: [{ type: "command", command: "echo personal" }] }] });
      assert.deepEqual(settings.env, { PERSONAL_FLAG: "1" });
      assert.deepEqual(settings.statusLine, { type: "command", command: "~/.claude/statusline.sh" });
      assert.deepEqual(settings.personalOnly, { nested: true }, "unknown key preserved");
      assert.equal(settings.theme.name, "light", "personal value wins over the template default");
      assert.equal(settings.theme.accent, "blue", "template default fills the unset nested key");
    } finally {
      await fx.cleanup();
    }
  });

  it("asserts the enabledPlugins + extraKnownMarketplaces entries the template declares and leaves the rest alone", async () => {
    const fx = await makeSettingsFixture({
      template: settingsTemplate({
        enabledPlugins: { "team@official": true },
        extraKnownMarketplaces: {
          official: { source: { source: "github", repo: "anthropics/plugins" } },
        },
      }),
      settings: personalSettings({
        enabledPlugins: { "personal@mine": true, "team@official": false },
        extraKnownMarketplaces: { mine: { source: { source: "github", repo: "me/mine" } } },
      }),
    });
    try {
      await installClaude({ root: fx.root, output: fx.output, settingsPath: fx.settingsPath });
      const settings = JSON.parse(await readFile(fx.settingsPath, "utf-8"));

      assert.deepEqual(
        settings.enabledPlugins,
        { "personal@mine": true, "team@official": true },
        "a declared entry wins over the live value; undeclared entries survive",
      );
      assert.deepEqual(
        settings.extraKnownMarketplaces,
        {
          mine: { source: { source: "github", repo: "me/mine" } },
          official: { source: { source: "github", repo: "anthropics/plugins" } },
        },
        "undeclared marketplaces survive beside the declared one",
      );
    } finally {
      await fx.cleanup();
    }
  });

  it("keeps the enabledPlugins entry Claude Code wrote when the template declares none — an empty key owns nothing", async () => {
    // Claude Code writes enabledPlugins when the user enables an installed
    // plugin, so a same-version re-install must not write an empty template map
    // over it: the plugin would stay installed but disabled, and nothing would
    // report it.
    const fx = await makeSettingsFixture({
      template: settingsTemplate(),
      settings: personalSettings({ enabledPlugins: { "agent-cortex@jaybeeuu": true } }),
    });
    try {
      await installClaude({ root: fx.root, output: fx.output, settingsPath: fx.settingsPath });
      const settings = JSON.parse(await readFile(fx.settingsPath, "utf-8"));

      assert.deepEqual(settings.enabledPlugins, { "agent-cortex@jaybeeuu": true });
    } finally {
      await fx.cleanup();
    }
  });

  it("dry-run plans the settings write without touching the filesystem", async () => {
    const fx = await makeSettingsFixture({
      template: settingsTemplate({ enabledPlugins: { "team@official": true } }),
    });
    try {
      const result = await installClaude({
        root: fx.root,
        output: fx.output,
        settingsPath: fx.settingsPath,
        dryRun: true,
      });

      assert.equal(result.settings?.action, "would-write");
      assert.equal(await pathExists(fx.settingsPath), false, "nothing written in dry-run");
    } finally {
      await fx.cleanup();
    }
  });

  it("re-running is idempotent — the second install leaves settings.json unchanged", async () => {
    const fx = await makeSettingsFixture({
      template: settingsTemplate({ enabledPlugins: { "team@official": true } }),
    });
    try {
      await installClaude({ root: fx.root, output: fx.output, settingsPath: fx.settingsPath });
      const first = await readFile(fx.settingsPath, "utf-8");

      const second = await installClaude({ root: fx.root, output: fx.output, settingsPath: fx.settingsPath });
      assert.equal(second.settings?.action, "unchanged");
      assert.equal(await readFile(fx.settingsPath, "utf-8"), first);
    } finally {
      await fx.cleanup();
    }
  });

  it("replaces a legacy symlinked settings.json with a real file, never writing through the template", async () => {
    const fx = await makeSettingsFixture({
      template: settingsTemplate({ enabledPlugins: { "team@official": true } }),
    });
    try {
      const templatePath = join(fx.root, "claude", "settings.json");
      const templateBefore = await readFile(templatePath, "utf-8");
      await mkdir(dirname(fx.settingsPath), { recursive: true });
      await symlink(templatePath, fx.settingsPath);

      const result = await installClaude({ root: fx.root, output: fx.output, settingsPath: fx.settingsPath });

      assert.equal(result.settings?.action, "removed-symlink");
      assert.equal(result.settings?.removedSymlink, true);
      assert.equal((await lstat(fx.settingsPath)).isSymbolicLink(), false, "symlink replaced by a real file");
      const settings = JSON.parse(await readFile(fx.settingsPath, "utf-8"));
      assert.deepEqual(settings.enabledPlugins, { "team@official": true });
      assert.equal(await readFile(templatePath, "utf-8"), templateBefore, "template never written through");
    } finally {
      await fx.cleanup();
    }
  });

  it("warns and skips when the package ships no claude/settings.json template", async () => {
    const fx = await makeSettingsFixture({ template: null });
    try {
      /** @type {string[]} */
      const warnings = [];
      const result = await installClaude({
        root: fx.root,
        output: fx.output,
        settingsPath: fx.settingsPath,
        warn: (m) => warnings.push(m),
      });

      assert.equal(result.settings, null);
      assert.ok(warnings.some((w) => w.includes("claude/settings.json")), "missing template is warned about");
      assert.equal(await pathExists(fx.settingsPath), false, "nothing written without a template");
    } finally {
      await fx.cleanup();
    }
  });
});
// ─── installClaude — managed CLAUDE.md section ────────────────────────────────

const MANAGED_BEGIN = "<!-- BEGIN agent-cortex:output-style -->";
const MANAGED_END = "<!-- END agent-cortex:output-style -->";
const OUTPUT_SOURCE = "## Output style (agent-cortex)\n\nRules for replies.\n";

/** Minimal package root carrying the output-style source, enough for
 * installClaude to materialise the managed CLAUDE.md section.
 * @param {{ source?: string | null, memory?: string }} [options]
 * @returns {Promise<{ root: string, output: string, instructionsPath: string, cleanup: () => Promise<void> }>} */
async function makeInstructionsFixture({ source = OUTPUT_SOURCE, memory } = {}) {
  const root = await makeTmp();
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({ name: "agent-cortex", version: "1.2.3", license: "MIT" }),
  );
  await writeFile(
    join(root, "token-map.json"),
    JSON.stringify({ capabilities: {}, paths: { plugin_root: { claude: "PLUGIN_ROOT" } } }),
  );
  await mkdir(join(root, "agents"));
  await mkdir(join(root, "skills"));
  if (source !== null) {
    await mkdir(join(root, "extensions", "output-style"), { recursive: true });
    await writeFile(join(root, "extensions", "output-style", "output-style.md"), source);
  }
  const output = join(root, "out");
  const instructionsPath = join(root, "claude-home", "CLAUDE.md");
  if (memory !== undefined) {
    await mkdir(dirname(instructionsPath), { recursive: true });
    await writeFile(instructionsPath, memory);
  }
  return { root, output, instructionsPath, cleanup: () => rm(root, { recursive: true, force: true }) };
}

const MANAGED_SECTION = `${MANAGED_BEGIN}\n${OUTPUT_SOURCE.trimEnd()}\n${MANAGED_END}\n`;

describe("installClaude — managed CLAUDE.md section", () => {
  it("creates CLAUDE.md with the managed section when the file does not exist", async () => {
    const fx = await makeInstructionsFixture();
    try {
      const result = await installClaude({ root: fx.root, output: fx.output, instructionsPath: fx.instructionsPath });

      assert.equal(result.instructions?.action, "written");
      assert.equal(await readFile(fx.instructionsPath, "utf-8"), MANAGED_SECTION);
    } finally {
      await fx.cleanup();
    }
  });

  it("appends the section to existing memory and keeps the user's text", async () => {
    const fx = await makeInstructionsFixture({ memory: "# My memory\n\nAlways run the tests.\n" });
    try {
      await installClaude({ root: fx.root, output: fx.output, instructionsPath: fx.instructionsPath });

      const written = await readFile(fx.instructionsPath, "utf-8");
      assert.ok(written.startsWith("# My memory\n\nAlways run the tests.\n\n"), "personal text kept at the top");
      assert.ok(written.endsWith(MANAGED_SECTION), "managed section appended");
    } finally {
      await fx.cleanup();
    }
  });

  it("replaces only the managed section, keeping memory text on both sides", async () => {
    const memory = `# Top\n\n${MANAGED_BEGIN}\n## Output style (agent-cortex)\n\nStale rules.\n${MANAGED_END}\n\n# Bottom\n\nKeep me.\n`;
    const fx = await makeInstructionsFixture({ memory });
    try {
      await installClaude({ root: fx.root, output: fx.output, instructionsPath: fx.instructionsPath });

      const written = await readFile(fx.instructionsPath, "utf-8");
      assert.equal(written, `# Top\n\n${MANAGED_SECTION}\n# Bottom\n\nKeep me.\n`);
      assert.equal(written.includes("Stale rules."), false, "stale block replaced");
    } finally {
      await fx.cleanup();
    }
  });

  it("re-running is idempotent — the second install reports unchanged", async () => {
    const fx = await makeInstructionsFixture({ memory: "# My memory\n" });
    try {
      await installClaude({ root: fx.root, output: fx.output, instructionsPath: fx.instructionsPath });
      const first = await readFile(fx.instructionsPath, "utf-8");

      const second = await installClaude({ root: fx.root, output: fx.output, instructionsPath: fx.instructionsPath });
      assert.equal(second.instructions?.action, "unchanged");
      assert.equal(await readFile(fx.instructionsPath, "utf-8"), first);
      assert.equal(first.split(MANAGED_BEGIN).length - 1, 1, "exactly one managed section");
    } finally {
      await fx.cleanup();
    }
  });

  it("leaves a file with an unterminated section unchanged and warns", async () => {
    const memory = `# My memory\n\n${MANAGED_BEGIN}\nHand-edited, no end marker.\n`;
    const fx = await makeInstructionsFixture({ memory });
    try {
      /** @type {string[]} */
      const warnings = [];
      const result = await installClaude({
        root: fx.root,
        output: fx.output,
        instructionsPath: fx.instructionsPath,
        warn: (m) => warnings.push(m),
      });

      assert.equal(result.instructions?.action, "skipped-unmanaged");
      assert.equal(await readFile(fx.instructionsPath, "utf-8"), memory, "file untouched");
      assert.ok(warnings.some((w) => w.includes("unterminated")), "unmatched markers are warned about");
    } finally {
      await fx.cleanup();
    }
  });

  it("dry-run plans the CLAUDE.md write without touching the filesystem", async () => {
    const fx = await makeInstructionsFixture();
    try {
      const result = await installClaude({
        root: fx.root,
        output: fx.output,
        instructionsPath: fx.instructionsPath,
        dryRun: true,
      });

      assert.equal(result.instructions?.action, "would-write");
      assert.equal(await pathExists(fx.instructionsPath), false, "nothing written in dry-run");
    } finally {
      await fx.cleanup();
    }
  });

  it("ships the real output-style source the pi extension reads", async () => {
    const real = await readFile(join(ROOT, "extensions", "output-style", "output-style.md"), "utf-8");
    assert.ok(real.startsWith("## Output style (agent-cortex)"), "canonical heading");

    const fx = await makeInstructionsFixture({ source: real });
    try {
      await installClaude({ root: fx.root, output: fx.output, instructionsPath: fx.instructionsPath });
      const written = await readFile(fx.instructionsPath, "utf-8");
      assert.ok(written.includes("### Write Simplified Technical English (ASD-STE100)"));
      assert.ok(written.includes("### Restate the context, never assume it"));
    } finally {
      await fx.cleanup();
    }
  });
});

// ─── Pipeline formula ────────────────────────────────────────────────────────

describe("installClaude — pipeline formula", () => {
  /** A package root that ships the formula, plus a bd-initialised project. */
  async function formulaFixture() {
    const root = await makePackageRoot();
    const formula = await readFile(
      join(dirname(fileURLToPath(import.meta.url)), "..", "skills", "planning", "create-task", "pipeline.formula.json"),
      "utf-8",
    );
    await mkdir(join(root, "skills", "planning", "create-task"), { recursive: true });
    await writeFile(join(root, "skills", "planning", "create-task", "pipeline.formula.json"), formula);
    const project = await makeTmp();
    await mkdir(join(project, ".beads"), { recursive: true });
    return { root, project, formula };
  }

  it("copies the formula into the project's .beads/formulas/ and states it is untracked", async () => {
    const { root, project, formula } = await formulaFixture();

    const result = await installClaude({ root, output: join(root, "out"), projectDir: project });

    const target = join(project, ".beads", "formulas", "pipeline.formula.json");
    assert.equal(result.formula.action, "written");
    assert.equal(result.formula.path, target);
    assert.equal(await readFile(target, "utf-8"), formula);
    assert.match(result.formula.message, /untracked file/);
  });

  it("reports a project with no .beads/ and completes the install", async () => {
    const { root } = await formulaFixture();
    const project = await makeTmp();

    const result = await installClaude({ root, output: join(root, "out"), projectDir: project });

    assert.equal(result.formula.action, "no-beads-dir");
    assert.ok(result.warnings.some((warning) => /No \.beads\/ directory/.test(warning)));
    assert.ok(await pathExists(join(root, "out", ".claude-plugin", "plugin.json")), "the plugin is written regardless");
  });

  it("does not touch the project for a generate-only --output run", async () => {
    const { root, project } = await formulaFixture();

    const result = await installClaude({ root, output: join(root, "out") });

    assert.equal(result.formula.path, null);
    assert.equal(await pathExists(join(project, ".beads", "formulas")), false);
  });
});
