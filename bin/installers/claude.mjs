// Install-time generator + registrar for the Claude Code plugin. A plain
// `agent-cortex install claude` MATERIALISES the plugin into a home-scoped
// directory (~/.agent-cortex/claude) and merges the committed
// claude/settings.json template into ~/.claude/settings.json; the generated
// plugin subtree is never committed — only that template, claude-extras/, and
// the gitignored $HOME target are stores. The materialised plugin is:
//
//   <output>/.claude-plugin/plugin.json     plugin manifest (version tracks the
//                                           package — never stale)
//   <output>/agents/<slug>.md               composed agents (agents/<name>/
//                                           agent.md + claude/ harness dirs,
//                                           {{CAPABILITY:...}}/{{PATH:...}}
//                                           substituted against token-map.json's
//                                           claude column, and the authored tool
//                                           list translated through the same
//                                           column)
//   <output>/skills/<name>/                 skill dirs COPIED flat (one dir per
//                                           skill, as Claude's <name>/SKILL.md
//                                           plugin scan expects) with .md files
//                                           token-substituted — no symlinks, so
//                                           literal {{CAPABILITY:...}}/{{PATH:...}}
//                                           never reaches Claude. Cross-skill
//                                           links are rewritten for the flat
//                                           layout (scripts/lib/skill-links.mjs),
//                                           so a grouped-tree handoff still
//                                           resolves in the plugin.
//   <output>/docs/...                       documents the skills read after
//                                           install (docs/skills/skill-anatomy.md),
//                                           copied verbatim at their
//                                           package-relative path — a skill
//                                           names them by {{PATH:key}}, so the
//                                           token map decides both location
//                                           and shipment
//   <output>/scripts/lib/...                shared modules a shipped skill
//                                           script runs (feedback.mjs,
//                                           yaml-scalar.mjs), copied the same
//                                           way — a JS import cannot be
//                                           token-substituted at install time
//   <output>/hooks.json + hooks/<scripts>   from hooks/claude/ (support files
//                                           referenced via ${CLAUDE_PLUGIN_ROOT})
//   <output>/.mcp.json + scripts/           hand-authored extras copied from
//                                           claude-extras/ (the canonical
//                                           store)
//
// Default output is ~/.agent-cortex/claude (the home install root
// ~/.agent-cortex doubles as the marketplace root — the installer writes
// ~/.agent-cortex/.claude-plugin/marketplace.json exposing ./claude, so
// `claude plugin marketplace add ~/.agent-cortex` works). `--output <dir>`
// generates the plugin subtree only — no marketplace manifest, no runtime
// registration (tests/CI). `--dry-run` plans without writing or spawning.
//
//   node bin/agent-cortex.mjs install claude
//                               materialises into ~/.agent-cortex/claude +
//                               marketplace manifest, AND registers the plugin
//                               with Claude Code via the `claude plugin` CLI
//                               (marketplace add → install → marketplace
//                               update → plugin update)
//   node bin/agent-cortex.mjs install claude --output <dir>
//                               generates only — no manifest, no registration
//   node bin/agent-cortex.mjs install claude --dry-run
//                               plans generation + registration without writing
//
// Registration is idempotent by state, not by exit code: `claude plugin
// marketplace list --json` decides add-vs-update and `claude plugin list
// --json` decides install-vs-update against the materialised version — a
// re-run is the update path, and a repeat install at the same version is a
// true no-op. If the `claude` CLI is missing or predates the plugin subcommand
// (v2+), the installer warns and prints the manual registration commands,
// exiting non-zero only with --require-register. After the commands run,
// `claude plugin list --json` is re-read: a plugin Claude Code reports as failed
// to load fails the install with its validation error, because those commands
// exit 0 on a manifest they reject. When that list cannot be read, or omits the
// plugin, the load state is unconfirmed and the installer warns instead of
// claiming success.
//
// Zero dependencies so it runs on the CI Node and local Node alike.

import { readFile, writeFile, mkdir, rm, copyFile, stat, readdir, chmod, rename, lstat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { join, dirname, basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import {
  bindImplementer,
  composeAgent,
  isAllTools,
  loadTokenMap,
  readStagedImplementer,
  substituteTokens,
  translateToolList,
} from "../../scripts/lib/compose-agent.mjs";
import { installShippedFiles } from "../../scripts/lib/docs.mjs";
import { isDirectory, isFile } from "../../scripts/lib/fs.mjs";
import { normaliseRepository } from "../../scripts/lib/manifest.mjs";
import { copyPipelineFormula } from "../../scripts/lib/pipeline-formula.mjs";
import { flattenSkillLinks } from "../../scripts/lib/skill-links.mjs";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = join(MODULE_DIR, "..", "..");

/** @typedef {import("../../scripts/lib/compose-agent.mjs").TokenMap} TokenMap */
/** @typedef {(msg: string) => void} Warn */

/**
 * Result of writing (or planning to write) a managed file.
 * @typedef {object} ManagedFileResult
 * @property {string} path
 * @property {"would-remove-symlink" | "unchanged" | "would-write" | "removed-symlink" | "written" | "skipped-unmanaged"} action
 * @property {boolean} removedSymlink
 */

/**
 * Register plan/outcome returned by registerClaude.
 * @typedef {object} RegisterClaudeResult
 * @property {string} marketplace
 * @property {string} plugin
 * @property {string[][]} commands
 * @property {boolean} dryRun
 * @property {boolean} registered
 * @property {boolean | null} enabled  Whether the user's settings enable the plugin;
 *                                     null when the settings could not be read or
 *                                     its state is unconfirmed.
 * @property {string[]} skipped
 */

// Home-scoped plugin install root. The parent dir (~/.agent-cortex) is the
// marketplace root: it carries .claude-plugin/marketplace.json exposing
// ./claude, so `claude plugin marketplace add ~/.agent-cortex` points Claude
// Code at the materialised plugin. Overridable in tests via HOME (node's
// os.homedir() honours $HOME on POSIX).
const DEFAULT_OUTPUT = join(homedir(), ".agent-cortex", "claude");

// Claude Code's user settings file: the default install merges the committed
// claude/settings.json template into it. `--output` leaves it alone; an
// explicit settingsPath is the programmatic (test/CI) seam that requests it.
const DEFAULT_SETTINGS_PATH = join(homedir(), ".claude", "settings.json");

// The committed user-settings template.
const SETTINGS_TEMPLATE = "claude/settings.json";

// Claude user memory — the global prompt. The installer owns only the marked
// section; everything outside the markers is the user's own text.
const DEFAULT_INSTRUCTIONS_PATH = join(homedir(), ".claude", "CLAUDE.md");
const INSTRUCTIONS_BEGIN = "<!-- BEGIN agent-cortex:output-style -->";
const INSTRUCTIONS_END = "<!-- END agent-cortex:output-style -->";
// Canonical prose, shared with the pi extension (extensions/output-style).
const INSTRUCTIONS_SOURCE = join("extensions", "output-style", "output-style.md");

// The only keys the installer owns outright: everything else in the live file
// is personal config the merge must preserve.
const SETTINGS_OWNED_KEYS = ["enabledPlugins", "extraKnownMarketplaces"];

// The token-map contract version this installer implements (token-map.json
// "version" field). A higher map version is rejected: the contract must be
// extended before this installer can trust it.
const CONTRACT_VERSION = 2;

const CLAUDE = "claude";

const DEFAULT_WARN = (/** @type {string} */ msg) => console.warn(`[claude-installer] ${msg}`);


const NAME_PREFIX = "agent-cortex:";

/**
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function byName(a, b) {
  return a.localeCompare(b);
}

/**
 * Compose every agent from agents/<name>/ — all harnesses share the composable sources.
 * `{{PATH:...}}` rows resolve against the plugin root, as they do in skills: a bare
 * relative path would name a file relative to the reader's working directory, and the
 * install ships the file under ${CLAUDE_PLUGIN_ROOT}.
 * @param {string} root
 * @param {{ pluginRoot: string | undefined, tokenMap: TokenMap, warn: Warn }} options
 * @returns {Promise<{ files: { file: string, content: string }[] }>}
 */
async function buildAgents(root, { pluginRoot, tokenMap, warn }) {
  const files = [];
  const entries = (await readdir(join(root, "agents"), { withFileTypes: true })).sort((a, b) =>
    byName(a.name, b.name),
  );

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = join(root, "agents", entry.name);
    if (!(await isFile(join(dir, "agent.md"))) || !(await isFile(join(dir, "claude", "frontmatter.json")))) continue;

    const fm = await composeAgent(root, entry.name, CLAUDE, { pluginRoot, resolveRelativePaths: true, tokenMap, warn });
    const slug = fm.name.startsWith(NAME_PREFIX) ? fm.name.slice(NAME_PREFIX.length) : fm.name;
    // The authored list resolves through token-map.json's claude column, exactly
    // as bin/installers/pi.mjs resolves it through the pi column: an authored
    // capability key becomes the name Claude Code exposes, a null binding is
    // omitted, a name that is not a capability key passes through (it may be a
    // native Claude Code tool), and a `command` binding throws.
    const tools = translateToolList(fm.tools, tokenMap, CLAUDE, { warn });
    // `["*"]` means every tool the session has, and Claude Code reads an absent
    // `tools` key that way, so the line is omitted rather than rendered: a
    // literal `*` is not a Claude Code tool name. agent-modes reads the absent
    // key on the flat path as all tools, so both harnesses agree.
    const toolsLine = isAllTools(tools) ? "" : `tools: ${tools.join(", ")}\n`;
    const header =
      `---\n` +
      `# GENERATED from agents/${entry.name}/ by bin/installers/claude.mjs — DO NOT EDIT.\n` +
      `name: ${slug}\n` +
      `description: ${JSON.stringify(fm.description)}\n` +
      toolsLine +
      `---\n`;
    files.push({ file: `${slug}.md`, content: `${header}\n${fm.body}\n` });
  }
  return { files };
}

/**
 * Copy the grouped source skills (skills/<group>/<name>/) into the plugin FLAT
 * (skills/<name>/ — Claude's plugin scan expects <name>/SKILL.md directly
 * under skills/), token-substituting .md files against token-map.json's claude
 * column (the same materialisation as bin/installers/pi.mjs: no symlinks, so
 * literal {{CAPABILITY:...}}/{{PATH:...}} never survives; non-.md files verbatim).
 * Flattening drops the group segment an authored cross-skill link relies on, so
 * each .md file's skill links are rewritten to the flat sibling path.
 * @param {string} root
 * @param {string} skillOut
 * @param {{ dryRun: boolean, pluginRoot: string | undefined, tokenMap: TokenMap, warn: Warn }} options
 * @returns {Promise<{ names: string[], md: number, files: number, dir: string }>}
 */
async function buildSkills(root, skillOut, { dryRun, pluginRoot, tokenMap, warn }) {
  // Names first: flattening needs the full set to recognise a skill segment in a
  // link, and every name is unique once flattened.
  const sources = [];
  const seen = new Map();
  for (const group of (await readdir(join(root, "skills"))).sort(byName)) {
    const groupDir = join(root, "skills", group);
    if (!(await isDirectory(groupDir))) continue;
    for (const name of (await readdir(groupDir)).sort(byName)) {
      const skillDir = join(groupDir, name);
      if (!(await isFile(join(skillDir, "SKILL.md")))) continue;
      if (seen.has(name)) {
        throw new Error(`duplicate skill name "${name}" (${seen.get(name)} and ${group}) — names must be unique when flattened`);
      }
      seen.set(name, group);
      sources.push({ name, dir: skillDir });
    }
  }

  const names = sources.map((source) => source.name);
  const nameSet = new Set(names);
  let md = 0;
  let files = 0;
  for (const source of sources) {
    /** @param {string} content @returns {string} */
    const transform = (content) =>
      flattenSkillLinks(
        substituteTokens(content, CLAUDE, tokenMap, {
          dropNullTools: true,
          pluginRoot,
          resolveRelativePaths: true,
          warn,
        }),
        nameSet,
      );
    const stats = await copyTree(source.dir, join(skillOut, source.name), transform, dryRun);
    md += stats.md;
    files += stats.files;
  }
  return { names, md, files, dir: skillOut };
}

/**
 * Recursively copy a tree; transform .md file contents, copy everything else verbatim.
 * @param {string} src
 * @param {string} dest
 * @param {(content: string) => string} transform
 * @param {boolean} dryRun
 * @returns {Promise<{ md: number, files: number }>}
 */
async function copyTree(src, dest, transform, dryRun) {
  let md = 0;
  let files = 0;
  for (const entry of await readdir(src, { withFileTypes: true })) {
    const from = join(src, entry.name);
    const to = join(dest, entry.name);
    if (entry.isDirectory()) {
      const stats = await copyTree(from, to, transform, dryRun);
      md += stats.md;
      files += stats.files;
    } else if (entry.isFile()) {
      files += 1;
      if (entry.name.endsWith(".md")) md += 1;
      if (dryRun) continue;
      await mkdir(dest, { recursive: true });
      if (entry.name.endsWith(".md")) await writeFile(to, transform(await readFile(from, "utf-8")));
      else await copyFile(from, to);
    }
  }
  return { md, files };
}

/**
 * plugin.json manifest; version tracks the package so it can never go stale.
 * @param {string} root
 * @returns {Promise<string>}
 */
async function buildPluginJson(root) {
  const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf-8"));
  return (
    JSON.stringify(
      {
        name: "agent-cortex",
        version: pkg.version,
        description: "Personal Claude Code plugin with custom agents and skills",
        author: { name: "jaybeeuu" },
        license: pkg.license ?? "MIT",
        // JSON.stringify drops an undefined value, so an unusable repository
        // is omitted instead of emitted as junk.
        repository: normaliseRepository(pkg.repository),
        hooks: "./hooks.json",
      },
      null,
      2,
    ) + "\n"
  );
}

/**
 * Marketplace manifest exposing the plugin at <marketplaceRoot>/<basename>.
 * Lives at `<marketplaceRoot>/.claude-plugin/marketplace.json` (the home
 * install root ~/.agent-cortex doubles as the marketplace root), so `claude
 * plugin marketplace add ~/.agent-cortex` resolves ./claude relative to the
 * manifest's directory.
 * @param {string} root
 * @param {string} outputName
 * @returns {Promise<{ name: string, owner: { name: string }, metadata: { description: string },
 *             plugins: { name: string, source: string, description: string }[] }>}
 */
async function buildMarketplaceManifest(root, outputName) {
  const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf-8"));
  return {
    name: "jaybeeuu",
    owner: { name: "jaybeeuu" },
    metadata: { description: "jaybeeuu's personal Claude Code plugins." },
    plugins: [
      {
        name: pkg.name.replace(/^@[^/]+\//, ""),
        source: `./${outputName}`,
        description: "Personal Claude Code plugin with custom agents and skills",
      },
    ],
  };
}

/**
 * Hook support files (hooks/claude/ except hooks.json) bundled into
 * hooks/ so hook commands can reference them via ${CLAUDE_PLUGIN_ROOT}.
 * hooks.json itself is special-cased to the plugin root (hooks.json).
 * @param {string} root
 * @returns {Promise<{ rel: string, content: string }[]>}
 */
async function buildHookFiles(root) {
  /** @type {{ rel: string, content: string }[]} */
  const files = [];
  const srcDir = join(root, "hooks", "claude");
  if (!(await isDirectory(srcDir))) return files;
  /**
   * @param {string} dir
   * @param {string} rel
   * @returns {Promise<void>}
   */
  const walk = async (dir, rel) => {
    const entries = await readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => byName(a.name, b.name));
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, join(rel, entry.name));
      else if (entry.name !== "hooks.json")
        files.push({ rel: join(rel, entry.name), content: await readFile(full, "utf-8") });
    }
  };
  await walk(srcDir, "");
  return files;
}

/**
 * Hand-authored extras the plugin needs that the generators don't produce:
 * the repo's claude-extras/ dir is the canonical store for .mcp.json and
 * scripts/, and the installer ships them to the output. Content is captured
 * at read time (not path-referenced) so the write-phase cleanup of the
 * output dir can never destroy the sources (outputs normally go to
 * ~/.agent-cortex/claude or a tmp dir, never into claude-extras/).
 * @param {string} root
 * @returns {Promise<{ rel: string, content: string | Buffer, mode: number }[]>}
 */
async function buildHandAuthored(root) {
  /** @type {{ rel: string, content: string | Buffer, mode: number }[]} */
  const items = [];
  const srcExtras = join(root, "claude-extras");
  if (await isFile(join(srcExtras, ".mcp.json"))) {
    const mcp = join(srcExtras, ".mcp.json");
    items.push({ rel: ".mcp.json", content: await readFile(mcp), mode: (await stat(mcp)).mode & 0o777 });
  }
  const scriptsDir = join(srcExtras, "scripts");
  if (await isDirectory(scriptsDir)) {
    for (const file of (await readdir(scriptsDir)).sort(byName)) {
      const src = join(scriptsDir, file);
      if (await isFile(src)) items.push({ rel: join("scripts", file), content: await readFile(src), mode: (await stat(src)).mode & 0o777 });
    }
  }
  return items;
}

// ─── Claude user settings ────────────────────────────────────────────────────

/**
 * Materialise ~/.claude/settings.json from the committed claude/settings.json
 * template with merge-keep-personal semantics (the same contract as the pi
 * installer's installSettings):
 *
 *   - template keys fill in defaults the live file lacks; every value already
 *     present in the live file wins (deeply), and unknown keys are preserved,
 *     so personal config survives re-install;
 *   - `enabledPlugins` and `extraKnownMarketplaces` are CLI-owned in the other
 *     direction: the entries the template declares are asserted (the template
 *     value wins for those), and entries it does not declare are kept. A
 *     template key that is empty or absent declares nothing and therefore owns
 *     nothing — silence never deletes, so a re-install cannot erase the entry
 *     Claude Code writes when the user enables the plugin. `permissions`,
 *     `hooks`, `env`, `statusLine` and every other key are never touched.
 * @param {{ root: string, target: string, dryRun: boolean, warn: Warn }} options
 * @returns {Promise<ManagedFileResult | null>}
 */
async function installSettings({ root, target, dryRun, warn }) {
  const template = await readTemplateJson(join(root, SETTINGS_TEMPLATE), warn);
  if (template === null) return null;

  const existing = await readJsonObject(target, warn);
  const merged = mergeSettings(template, existing);
  for (const key of SETTINGS_OWNED_KEYS) {
    const value = mergeOwnedSetting(template[key], existing[key]);
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }

  const content = `${JSON.stringify(merged, null, 2)}\n`;
  return writeManagedFile({ target, content, dryRun });
}

/**
 * Merge one CLI-owned settings key. The template asserts the entries it
 * declares — its value wins for exactly those — and every entry it does not
 * declare survives from the live file. An empty or absent template key declares
 * nothing, so the live value passes through untouched: silence never deletes.
 * @param {unknown} template
 * @param {unknown} existing
 * @returns {unknown}
 */
function mergeOwnedSetting(template, existing) {
  if (!isPlainObject(template) || !isPlainObject(existing)) return existing === undefined ? template : existing;
  return { ...existing, ...template };
}

/**
 * Merge the committed template over the live file. Template keys fill in
 * defaults, live values win (deeply), and keys the template does not know about
 * are preserved — re-installing never discards personal or Claude-written config.
 * @param {Record<string, any>} template
 * @param {Record<string, any>} existing
 * @returns {Record<string, any>}
 */
function mergeSettings(template, existing) {
  /** @type {Record<string, any>} */
  const merged = {};
  for (const key of Object.keys(template)) {
    const templateValue = template[key];
    const existingValue = existing[key];
    if (isPlainObject(templateValue) && isPlainObject(existingValue)) {
      merged[key] = mergeSettings(templateValue, existingValue);
    } else {
      merged[key] = key in existing ? existingValue : templateValue;
    }
  }
  for (const key of Object.keys(existing)) {
    if (!(key in merged)) merged[key] = existing[key];
  }
  return merged;
}

/**
 * Write a managed file. A legacy symlink is replaced with a real file by writing
 * a sibling temp file and renaming it over the target — rename replaces the link
 * itself, so a committed template is never written through.
 * Returns the action taken so the CLI can report the plan (dry-run included).
 * @param {{ target: string, content: string, dryRun: boolean }} options
 * @returns {Promise<ManagedFileResult>}
 */
async function writeManagedFile({ target, content, dryRun }) {
  const symlink = await isSymlink(target);
  const current = await readFileMaybe(target);

  if (dryRun) {
    return {
      path: target,
      action: symlink ? "would-remove-symlink" : current === content ? "unchanged" : "would-write",
      removedSymlink: symlink,
    };
  }
  if (!symlink && current === content) {
    return { path: target, action: "unchanged", removedSymlink: false };
  }

  await mkdir(dirname(target), { recursive: true });
  const tmp = join(dirname(target), `.${basename(target)}.${process.pid}.tmp`);
  try {
    await writeFile(tmp, content);
    await rename(tmp, target);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
  return { path: target, action: symlink ? "removed-symlink" : "written", removedSymlink: symlink };
}

// ─── Claude user memory (CLAUDE.md) ──────────

/**
 * Materialise the output-style block into the managed section of ~/.claude/CLAUDE.md.
 *
 * The section is delimited by HTML comments, so a re-install replaces only the
 * text between them and every other line of the user's memory file survives. A
 * file with exactly one marker (hand-edited or truncated) is left untouched with
 * a warning, never guessed at.
 * @param {{ root: string, target: string, dryRun: boolean, warn: Warn }} options
 * @returns {Promise<ManagedFileResult | null>}
 */
async function installInstructions({ root, target, dryRun, warn }) {
  const block = await readFileMaybe(join(root, INSTRUCTIONS_SOURCE));
  if (block === null) {
    warn(`no ${INSTRUCTIONS_SOURCE} source in the package — skipping CLAUDE.md`);
    return null;
  }
  const content = mergeManagedSection(await readFileMaybe(target), block);
  if (content === null) {
    warn(`${target} has an unterminated agent-cortex section — left unchanged; fix the markers by hand`);
    return { path: target, action: "skipped-unmanaged", removedSymlink: false };
  }
  return writeManagedFile({ target, content, dryRun });
}

/**
 * Return `existing` with the managed section replaced by `block`, or null when
 * the file carries unmatched markers. A file without markers gets the section
 * appended, so personal memory text is never disturbed.
 * @param {string | null} existing
 * @param {string} block
 * @returns {string | null}
 */
function mergeManagedSection(existing, block) {
  const managed = `${INSTRUCTIONS_BEGIN}\n${block.trimEnd()}\n${INSTRUCTIONS_END}`;
  if (existing === null) return `${managed}\n`;

  const start = existing.indexOf(INSTRUCTIONS_BEGIN);
  const end = existing.indexOf(INSTRUCTIONS_END);
  if (start === -1 && end === -1) {
    const head = existing.replace(/\s*$/, "");
    return head === "" ? `${managed}\n` : `${head}\n\n${managed}\n`;
  }
  if (start === -1 || end === -1 || end < start) return null;

  const before = existing.slice(0, start).replace(/\s*$/, "");
  const after = existing.slice(end + INSTRUCTIONS_END.length).replace(/^\s*/, "").replace(/\s*$/, "");
  return `${[before, managed, after].filter((part) => part !== "").join("\n\n")}\n`;
}

/**
 * Remove the CLI-owned entries an install declared — the exact inverse of
 * installSettings.
 *
 * Install asserts only the entries the template declares, so uninstall removes
 * only those keys: an `enabledPlugins` entry the user added, an
 * `extraKnownMarketplaces` entry another plugin brought, and every other key in
 * the file survive untouched. `declared` carries the entries the install's own
 * registration names (the plugin id and marketplace it registered) in addition
 * to the template's, because Claude Code — not the template — writes those keys
 * when the user enables the plugin.
 *
 * A key left empty by the removal is dropped, so the file returns to the shape
 * it had before the install claimed it. Nothing is written when no declared
 * entry was present, and `dryRun` reports the same plan without writing.
 * @param {{ root: string, target: string, declared: Record<string, string[]>, dryRun: boolean, warn: Warn }} options
 * @returns {Promise<{ path: string, action: string, removed: string[] } | null>} null when there is no settings file
 */
async function uninstallSettings({ root, target, declared, dryRun, warn }) {
  const raw = await readFileMaybe(target);
  if (raw === null) return null;
  const existing = tryParseJsonObject(raw);
  if (existing === null) {
    warn(`${target} is not a JSON object — left unchanged; remove its agent-cortex entries by hand`);
    return { path: target, action: "skipped-unreadable", removed: [] };
  }
  const template = await readTemplateJson(join(root, SETTINGS_TEMPLATE), warn);

  const next = /** @type {Record<string, any>} */ (JSON.parse(JSON.stringify(existing)));
  /** @type {string[]} */
  const removed = [];
  for (const key of SETTINGS_OWNED_KEYS) {
    const owned = next[key];
    if (!isPlainObject(owned)) continue;
    const declaredKeys = new Set([...Object.keys(template?.[key] ?? {}), ...(declared[key] ?? [])]);
    for (const name of declaredKeys) {
      if (!(name in owned)) continue;
      delete owned[name];
      removed.push(`${key}[${JSON.stringify(name)}]`);
    }
    if (Object.keys(owned).length === 0) delete next[key];
  }
  if (removed.length === 0) return { path: target, action: "unchanged", removed };

  const written = await writeManagedFile({ target, content: `${JSON.stringify(next, null, 2)}\n`, dryRun });
  return { path: written.path, action: written.action, removed };
}

/**
 * Remove the managed section installInstructions wrote into the user's memory
 * file — only the text between the markers, so personal memory survives. A file
 * without both markers, or without markers at all, is left untouched.
 * @param {{ target: string, dryRun: boolean }} options
 * @returns {Promise<ManagedFileResult | null>} null when there is no memory file
 */
async function uninstallInstructions({ target, dryRun }) {
  const existing = await readFileMaybe(target);
  if (existing === null) return null;
  const next = stripManagedSection(existing);
  if (next === existing) return { path: target, action: "unchanged", removedSymlink: false };
  return writeManagedFile({ target, content: next, dryRun });
}

/**
 * Return `existing` without the managed section, or the same string when there
 * is nothing this installer owns. Both markers are required: a half-written
 * section is the user's problem to fix, not a range to guess at.
 * @param {string} existing
 * @returns {string}
 */
function stripManagedSection(existing) {
  const start = existing.indexOf(INSTRUCTIONS_BEGIN);
  const end = existing.indexOf(INSTRUCTIONS_END);
  if (start === -1 || end === -1 || end < start) return existing;
  const before = existing.slice(0, start).replace(/\s*$/, "");
  const after = existing.slice(end + INSTRUCTIONS_END.length).replace(/^\s*/, "").replace(/\s*$/, "");
  const body = [before, after].filter((part) => part !== "").join("\n\n");
  return body === "" ? "" : `${body}\n`;
}

/**
 * @param {string} filePath
 * @param {Warn} warn
 * @returns {Promise<Record<string, any> | null>}
 */
async function readTemplateJson(filePath, warn) {
  const raw = await readFileMaybe(filePath);
  if (raw === null) {
    warn(`no ${filePath} template in the package — skipping`);
    return null;
  }
  const parsed = tryParseJsonObject(raw);
  if (parsed === null) throw new Error(`${filePath} is not a JSON object`);
  return parsed;
}

/**
 * @param {string} filePath
 * @param {Warn} warn
 * @returns {Promise<Record<string, any>>}
 */
async function readJsonObject(filePath, warn) {
  const raw = await readFileMaybe(filePath);
  if (raw === null) return {};
  const parsed = tryParseJsonObject(raw);
  if (parsed === null) {
    warn(`${filePath} is not a JSON object — ignoring its contents`);
    return {};
  }
  return parsed;
}

/**
 * @param {string} raw
 * @returns {Record<string, any> | null}
 */
function tryParseJsonObject(raw) {
  try {
    const parsed = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * @param {string} filePath
 * @returns {Promise<string | null>}
 */
async function readFileMaybe(filePath) {
  try {
    return await readFile(filePath, "utf-8");
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code === "ENOENT") return null;
    throw err;
  }
}

/**
 * @param {string} filePath
 * @returns {Promise<boolean>}
 */
async function isSymlink(filePath) {
  try {
    return (await lstat(filePath)).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Result of generating (or planning) the Claude Code plugin.
 * @typedef {object} InstallClaudeResult
 * @property {string} output
 * @property {string | null} marketplaceRoot
 * @property {string | null} manifestPath
 * @property {object | null} marketplaceManifest
 * @property {string[]} agents
 * @property {{ names: string[], md: number, files: number, dir: string }} skills
 * @property {{ files: string[] }} shipped
 * @property {import("../../scripts/lib/pipeline-formula.mjs").FormulaCopy} formula
 * @property {boolean} hooks
 * @property {string[]} hookFiles
 * @property {string[]} handAuthored
 * @property {{ path: string, action: string, removedSymlink: boolean } | null} settings
 * @property {{ path: string, action: string, removedSymlink: boolean } | null} instructions
 * @property {string} pluginVersion
 * @property {string} tokenMap
 * @property {string | null} implementer
 * @property {string[]} warnings
 * @property {boolean} dryRun
 */

/**
 * Generate the Claude Code plugin subtree.
 *
 * @param {object} options
 * @param {string} [options.root]        Package root (contains agents/, skills/, token-map.json, …).
 *                                       Defaults to the repo containing this module.
 * @param {string} [options.output]      Plugin target dir. Defaults to ~/.agent-cortex/claude;
 *                                       the default install additionally writes the marketplace
 *                                       manifest at ~/.agent-cortex/.claude-plugin/marketplace.json.
 * @param {string} [options.pluginRoot]  Override plugin_root used for {{PATH:...}} resolution
 *                                       (default: token-map.json's claude value)
 * @param {boolean} [options.dryRun]     Plan and report without writing anything.
 * @param {string} [options.settingsPath] Claude user-settings target
 *                                       (default ~/.claude/settings.json). Passing it
 *                                       explicitly materialises settings even with
 *                                       --output — the test/CI seam.
 * @param {string} [options.instructionsPath] Claude user-memory target
 *                                       (default ~/.claude/CLAUDE.md). Passing it
 *                                       explicitly materialises the section even
 *                                       with --output — the test/CI seam.
 * @param {string | null} [options.projectDir] Consumer project whose `.beads/formulas/`
 *                                       receives the pipeline formula. Defaults to the cwd
 *                                       for a plain install and to null for `--output`.
 * @param {string} [options.implementer] Implementer profile to bind (default: the
 *                                       profile recorded in an existing install, else
 *                                       token-map.json's default, ralph).
 * @param {(msg: string) => void} [options.warn] Warning sink, also collected in `warnings`.
 * @returns {Promise<InstallClaudeResult>}
 */
export async function installClaude({ root = PACKAGE_ROOT, output, dryRun = false, pluginRoot, settingsPath, instructionsPath, projectDir, implementer, warn = DEFAULT_WARN } = {}) {
  const sourceTokenMap = await loadTokenMap(root);
  if (typeof sourceTokenMap.version === "number" && sourceTokenMap.version > CONTRACT_VERSION) {
    throw new Error(
      `token-map.json version ${sourceTokenMap.version} is newer than the contract version ${CONTRACT_VERSION} this installer implements — upgrade agent-cortex`,
    );
  }

  const warnings = /** @type {string[]} */ ([]);
  const warnSink = (/** @type {string} */ msg) => {
    warnings.push(msg);
    warn(msg);
  };

  const out = output ?? DEFAULT_OUTPUT;
  const bound = bindImplementer(sourceTokenMap, implementer ?? (await readStagedImplementer(out)));
  const tokenMap = bound.tokenMap;
  // The marketplace manifest is part of the home install (default target) only:
  // --output is generate-only (tests/CI), matching its no-registration semantics.
  const isDefaultInstall = output === undefined;
  const marketplaceRoot = isDefaultInstall ? dirname(out) : null;
  const manifestPath = isDefaultInstall && marketplaceRoot !== null ? join(marketplaceRoot, ".claude-plugin", "marketplace.json") : null;

  const rootPlugin = pluginRoot ?? /** @type {string | undefined} */ (tokenMap.paths.plugin_root?.[CLAUDE]);

  // Read hand-authored extras from the canonical claude-extras/ dir BEFORE
  // the cleanup below (defensive: the output is normally ~/.agent-cortex/claude
  // or a tmp dir, never claude-extras/, but clearing the output first would
  // still destroy sources if they ever collided). They are re-copied fresh in
  // the write phase. In dry-run nothing is cleaned or written.
  const cleanable = ["agents", "skills", "docs", ".claude-plugin", "hooks", "scripts", "hooks.json", ".mcp.json", "token-map.json"];
  const handAuthored = await buildHandAuthored(root);

  // Regenerate the plugin children (removes stale output from earlier flows,
  // e.g. old symlinked skills). Must happen BEFORE the build helpers write.
  if (!dryRun) {
    for (const child of cleanable) {
      await rm(join(out, child), { recursive: true, force: true });
    }
    await mkdir(out, { recursive: true });
  }

  // The default install owns ~/.claude/settings.json and the managed section of
  // ~/.claude/CLAUDE.md; --output is the generate-only form and leaves the
  // user's Claude config alone. Explicit paths request the write regardless
  // (the test/CI seam).
  const settingsTarget = settingsPath ?? DEFAULT_SETTINGS_PATH;
  const settings =
    isDefaultInstall || settingsPath !== undefined
      ? await installSettings({ root, target: settingsTarget, dryRun, warn: warnSink })
      : null;

  const instructionsTarget = instructionsPath ?? DEFAULT_INSTRUCTIONS_PATH;
  const instructions =
    isDefaultInstall || instructionsPath !== undefined
      ? await installInstructions({ root, target: instructionsTarget, dryRun, warn: warnSink })
      : null;

  const agents = await buildAgents(root, { pluginRoot: rootPlugin, tokenMap, warn: warnSink });
  const skillOut = join(out, "skills");
  const skills = await buildSkills(root, skillOut, { dryRun, pluginRoot: rootPlugin, tokenMap, warn: warnSink });
  const shipped = await installShippedFiles({ root, output: out, dryRun, tokenMap });
  // A plain install writes the pipeline formula into the project it is run from;
  // `--output` is generate-only and writes nothing outside its own tree.
  const formula = await copyPipelineFormula({
    root,
    projectDir: projectDir !== undefined ? projectDir : isDefaultInstall ? process.cwd() : null,
    dryRun,
  });
  if (formula.action === "no-beads-dir" || formula.action === "source-missing") warnSink(formula.message);
  const pluginJson = await buildPluginJson(root);
  const hooksSrc = join(root, "hooks", "claude", "hooks.json");
  const hooksJson = (await isFile(hooksSrc)) ? await readFile(hooksSrc, "utf-8") : null;
  const hookFiles = await buildHookFiles(root);
  const marketplaceManifest = isDefaultInstall ? await buildMarketplaceManifest(root, basename(out)) : null;

  const summary = {
    output: out,
    marketplaceRoot,
    manifestPath,
    marketplaceManifest,
    pluginVersion: JSON.parse(pluginJson).version,
    agents: agents.files.map((f) => f.file.replace(/\.md$/, "")),
    skills: { names: skills.names, md: skills.md, files: skills.files, dir: skillOut },
    shipped,
    formula,
    hooks: hooksJson !== null,
    hookFiles: hookFiles.map((f) => f.rel),
    handAuthored: handAuthored.map((f) => f.rel),
    settings,
    instructions,
    tokenMap: join(out, "token-map.json"),
    implementer: bound.implementer ?? null,
    warnings,
    dryRun,
  };

  if (dryRun) {
    console.log(`DRY-RUN — would generate into ${out}, no files written:`);
    console.log(`  agents: ${summary.agents.join(", ")}`);
    console.log(`  skills: ${summary.skills.names.length} copied → ${skillOut}/<name>/ (token-substituted)`);
    if (shipped.files.length) console.log(`  shipped files: ${shipped.files.join(", ")} (verbatim copies under ${out}/)`);
    if (formula.path !== null) console.log(`  pipeline formula: ${formula.message}`);
    console.log(`  .claude-plugin/plugin.json (version ${JSON.parse(pluginJson).version})`);
    if (isDefaultInstall && manifestPath) {
      console.log(`  marketplace manifest → ${manifestPath} (plugin agent-cortex @ ./${basename(out)})`);
    }
    if (summary.hooks) console.log("  hooks.json (from hooks/claude/hooks.json)");
    if (summary.hookFiles.length)
      console.log(`  hook scripts: ${summary.hookFiles.join(", ")} (bundled into ${join(out, "hooks")}/)`);
    if (summary.handAuthored.length)
      console.log(`  hand-authored files: ${summary.handAuthored.join(", ")} (copied from repo claude-extras/)`);
    if (summary.settings) console.log(`  settings → ${summary.settings.path} (${summary.settings.action})`);
    if (summary.instructions)
      console.log(`  CLAUDE.md → ${summary.instructions.path} (${summary.instructions.action})`);
    return summary;
  }

  // Write phase — the cleanup before buildSkills already cleared stale children.
  if (settings) console.log(`Materialised Claude settings → ${settings.path} (${settings.action})`);
  if (instructions && instructions.action !== "skipped-unmanaged")
    console.log(`Materialised CLAUDE.md section → ${instructions.path} (${instructions.action})`);
  const agentOut = join(out, "agents");
  await mkdir(agentOut, { recursive: true });
  for (const { file, content } of agents.files) {
    await writeFile(join(agentOut, file), content);
  }
  console.log(`Generated ${summary.agents.length} Claude agent(s): ${summary.agents.join(", ")}`);

  await mkdir(skillOut, { recursive: true });
  console.log(
    `Copied ${summary.skills.names.length} skill(s) → ${skillOut}/<name>/ (token-substituted, no symlinks)`,
  );
  if (shipped.files.length)
    console.log(`Copied ${shipped.files.length} shipped file(s) → ${out}/ (verbatim): ${shipped.files.join(", ")}`);
  if (formula.path !== null) console.log(formula.message);

  await mkdir(join(out, ".claude-plugin"), { recursive: true });
  await writeFile(join(out, ".claude-plugin", "plugin.json"), pluginJson);
  console.log(`Wrote ${join(out, ".claude-plugin", "plugin.json")}`);
  await writeFile(join(out, "token-map.json"), `${JSON.stringify(tokenMap, null, 2)}\n`);
  console.log(`Wrote ${join(out, "token-map.json")}${bound.implementer ? ` (implementer: ${bound.implementer})` : ""}`);

  if (isDefaultInstall && manifestPath && marketplaceManifest) {
    const manifestDir = dirname(manifestPath);
    await mkdir(manifestDir, { recursive: true });
    await writeFile(manifestPath, JSON.stringify(marketplaceManifest, null, 2) + "\n");
    console.log(`Wrote ${manifestPath} (plugin agent-cortex @ ./${basename(out)})`);
  }

  if (hooksJson !== null) {
    await writeFile(join(out, "hooks.json"), hooksJson);
    console.log(`Wrote ${join(out, "hooks.json")} (from ${hooksSrc})`);

    if (hookFiles.length > 0) {
      const hookOut = join(out, "hooks");
      await mkdir(hookOut, { recursive: true });
      for (const { rel, content } of hookFiles) {
        const dest = join(hookOut, rel);
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, content);
      }
      console.log(`Bundled ${hookFiles.length} hook support file(s) into ${hookOut}`);
    }
  } else {
    console.log(`Skipped hooks.json — ${hooksSrc} not found`);
  }

  if (handAuthored.length > 0) {
    for (const { rel, content, mode } of handAuthored) {
      const dest = join(out, rel);
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, content);
      if (mode !== undefined) await chmod(dest, mode);
    }
    console.log(`Copied hand-authored file(s): ${summary.handAuthored.join(", ")}`);
  }

  return summary;
}
// ─── Claude Code registration ────────────────────────────────────────────────

// The `claude` CLI on PATH. Overridable in tests via the claudeBin option.
const DEFAULT_CLAUDE_BIN = "claude";

/**
 * Validate a marketplace manifest object; returns the marketplace and plugin
 * names that `claude plugin` commands address.
 * @param {any} manifest
 * @param {string} label
 * @returns {{ marketplace: string, plugin: string }}
 */
function parseMarketplaceManifest(manifest, label) {
  const marketplace = manifest.name;
  const plugin = manifest.plugins?.[0]?.name;
  if (typeof marketplace !== "string" || typeof plugin !== "string") {
    throw new Error(
      `unparsable marketplace manifest (${label}): expected { name, plugins: [{ name }] }`,
    );
  }
  return { marketplace, plugin };
}

/**
 * Read the marketplace manifest that exposes the plugin at install root
 * (<root>/.claude-plugin/marketplace.json).
 * @param {string} root
 * @returns {Promise<{ manifest: any, path: string }>}
 */
async function readMarketplaceManifest(root) {
  const manifestPath = join(root, ".claude-plugin", "marketplace.json");
  let manifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath, "utf-8"));
  } catch (err) {
    throw new Error(
      `no Claude marketplace manifest at ${manifestPath} (${/** @type {Error} */ (err).message}) — ` +
        `"agent-cortex install claude" registers the plugin by pointing Claude Code at the install root`,
    );
  }
  return { manifest, path: manifestPath };
}

/**
 * Version of the materialised plugin (<root>/<source>/.claude-plugin/plugin.json,
 * where <source> is the marketplace manifest's plugin source) — the signature a
 * directory-source marketplace exposes to `claude plugin`. Read when the version
 * is not passed explicitly; undefined when it cannot be determined.
 * @param {string} root
 * @param {any} manifest
 * @returns {Promise<string | undefined>}
 */
async function readMaterialisedPluginVersion(root, manifest) {
  const source = manifest.plugins?.[0]?.source;
  if (typeof source !== "string") return undefined;
  const pluginDir = source.startsWith(".") ? join(root, source) : resolve(source);
  try {
    return JSON.parse(await readFile(join(pluginDir, ".claude-plugin", "plugin.json"), "utf-8")).version;
  } catch {
    return undefined;
  }
}

/** Run one claude plugin command, inheriting its output; rejects on failure.
 * @param {string} claudeBin
 * @param {string[]} args
 * @returns {Promise<void>} */
function runClaudeCommand(claudeBin, args) {
  const label = `${claudeBin} ${args.join(" ")}`;
  return new Promise((resolve, reject) => {
    const child = spawn(claudeBin, args, { stdio: "inherit" });
    child.on("error", (err) => reject(new Error(`failed to run "${label}": ${err.message}`)));
    child.on("exit", (code, signal) => {
      if (code === 0) resolve();
      else if (code !== null) reject(new Error(`"${label}" exited ${code}`));
      else reject(new Error(`"${label}" was terminated by ${signal}`));
    });
  });
}

/**
 * Probe whether `claudeBin` supports the plugin CLI by running
 * `claude plugin --help` with output suppressed. Resolves `{ ok: true }` when
 * it exits 0, otherwise `{ ok: false, message }` naming the failure (missing
 * binary vs missing subcommand) so registration can give targeted guidance.
 * @param {string} claudeBin
 * @returns {Promise<{ ok: true } | { ok: false, message: string }>}
 */
function probePluginSupport(claudeBin) {
  return new Promise((resolve) => {
    const child = spawn(claudeBin, ["plugin", "--help"], { stdio: "ignore" });
    child.on("error", (err) =>
      resolve({
        ok: false,
        message: `cannot run "${claudeBin}" (${err.message}) — is Claude Code installed and on PATH?`,
      }),
    );
    child.on("exit", (code) => {
      if (code === 0) resolve({ ok: true });
      else
        resolve({
          ok: false,
          message:
            `"${claudeBin}" lacks the "plugin" subcommand — its Claude Code build predates plugin support; ` +
            `update to a build with the plugin CLI (v2+), e.g. "pnpm add -g @anthropic-ai/claude-code@latest", and re-run`,
        });
    });
  });
}

/**
 * Run a claude plugin command capturing stdout; null when the command fails.
 * @param {string} claudeBin
 * @param {string[]} args
 * @returns {Promise<string | null>}
 */
function queryClaudeCommand(claudeBin, args) {
  const label = `${claudeBin} ${args.join(" ")}`;
  return new Promise((resolve, reject) => {
    const child = spawn(claudeBin, args, { stdio: ["ignore", "pipe", "ignore"] });
    let stdout = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.on("error", (err) => reject(new Error(`failed to run "${label}": ${err.message}`)));
    child.on("exit", (code) => {
      if (code !== 0) resolve(null);
      else resolve(stdout);
    });
  });
}

/**
 * Whether `claude plugin marketplace list` already registers `marketplace`.
 * Unparseable output counts as not-registered: the fallback `marketplace add`
 * is itself idempotent (the CLI reports "already on disk", exit 0).
 * @param {string} claudeBin
 * @param {string} marketplace
 * @returns {Promise<boolean>}
 */
async function marketplaceRegistered(claudeBin, marketplace) {
  const out = await queryClaudeCommand(claudeBin, ["plugin", "marketplace", "list", "--json"]);
  if (out == null) return false;
  try {
    const entries = JSON.parse(out.trim());
    return Array.isArray(entries) && entries.some((entry) => entry?.name === marketplace);
  } catch {
    return false;
  }
}

/**
 * Installed version of `pluginId` per `claude plugin list --json`; null when
 * not installed or the output is unreadable (the caller falls back to the
 * idempotent `plugin install`).
 * @param {string} claudeBin
 * @param {string} pluginId
 * @returns {Promise<string | null>}
 */
async function installedPluginVersion(claudeBin, pluginId) {
  const out = await queryClaudeCommand(claudeBin, ["plugin", "list", "--json"]);
  if (out == null) return null;
  try {
    const entries = JSON.parse(out.trim());
    const entry = Array.isArray(entries) ? entries.find((e) => e?.id === pluginId) : undefined;
    return typeof entry?.version === "string" ? entry.version : null;
  } catch {
    return null;
  }
}

/**
 * Verdict of `claude plugin list --json` on whether `pluginId` actually loads.
 * An entry carries `errors` when the materialised manifest could not be loaded
 * (the CLI then also reports version "unknown") — a broken plugin that every
 * install command still exits 0 on. Unreadable or unexpected output yields
 * `unknown`, and a readable list that omits the plugin yields `not-listed`:
 * both are no verdict, never a false failure.
 * @typedef {{ verdict: "unknown" } | { verdict: "not-listed" } | { verdict: "loaded" } | { verdict: "failed", errors: string[] }} PluginLoadVerdict
 */

/**
 * The string members of `values`, in order.
 * @param {unknown[]} values
 * @returns {string[]}
 */
function stringValues(values) {
  /** @type {string[]} */
  const strings = [];
  for (const value of values) if (typeof value === "string") strings.push(value);
  return strings;
}

/**
 * @param {string} claudeBin
 * @param {string} pluginId
 * @returns {Promise<PluginLoadVerdict>}
 */
async function pluginLoadVerdict(claudeBin, pluginId) {
  const out = await queryClaudeCommand(claudeBin, ["plugin", "list", "--json"]);
  if (out == null) return { verdict: "unknown" };
  /** @type {any} */
  let entries;
  try {
    entries = JSON.parse(out.trim() || "[]");
  } catch {
    return { verdict: "unknown" };
  }
  if (!Array.isArray(entries)) return { verdict: "unknown" };
  const entry = entries.find((/** @type {any} */ e) => e?.id === pluginId);
  if (entry === undefined) return { verdict: "not-listed" };
  const errors = Array.isArray(entry.errors) ? stringValues(/** @type {unknown[]} */ (entry.errors)) : [];
  return errors.length > 0 ? { verdict: "failed", errors } : { verdict: "loaded" };
}

/**
 * Register the materialised plugin with Claude Code by driving the `claude
 * plugin` CLI against the home install root as the marketplace source.
 * Idempotent by STATE, not by exit code (the CLI exits 0 on re-add /
 * re-install, saying "already on disk"/"already installed"):
 *
 *   `claude plugin marketplace list --json`  → add the marketplace when
 *     missing, otherwise `marketplace update` refreshes the directory source
 *     (a re-run is the documented UPDATE path)
 *   `claude plugin list --json`               → `plugin install` when not
 *     installed, `plugin update` when the materialised version is newer,
 *     nothing when the installed version already matches (a repeat install is
 *     a true no-op)
 *
 * Both reads degrade gracefully: unparseable output just runs the idempotent
 * add/install (whose non-zero exits surface as genuine failures). The manifest
 * and the materialised version come from <root>/.claude-plugin/marketplace.json
 * and the plugin source's plugin.json unless passed explicitly via
 * `manifest`/`pluginVersion` (installClaude hands both through so --dry-run
 * never needs files on disk).
 *
 * When the `claude` CLI is unusable (missing on PATH, or a build predating the
 * plugin subcommand), the installer warns loudly and prints the exact commands
 * to complete registration manually, exiting non-zero only when
 * `requireRegister` is set — the default is warn-only because the plugin is
 * already materialised by then; the file side of the install succeeded.
 *
 * A plugin that `claude plugin list --json` reports as failed to load is never
 * reported as a success: the plugin commands exit 0 on an invalid manifest, so
 * the run throws with Claude's validation error (which names the manifest)
 * rather than leaving every skill and agent in the plugin silently unavailable.
 * When that list cannot be read, or does not list the plugin, the load state is
 * unconfirmed: the install warns and skips the success line.
 *
 * A loaded plugin that the user's settings do not enable loads nothing either:
 * Claude Code reads `enabledPlugins` from that file, and registration skips the
 * install as "already installed", so the run warns with the command that fixes
 * it rather than reporting a working install.
 *
 * @param {object} options
 * @param {string} [options.root]            Marketplace root carrying .claude-plugin/…
 *                                           (defaults to the repo containing this module)
 * @param {string} [options.claudeBin]       The `claude` executable (default: `claude` from PATH)
 * @param {boolean} [options.dryRun]         Plan and report without running or writing
 * @param {object} [options.manifest]        Pre-parsed marketplace manifest (skips the file read)
 * @param {string} [options.pluginVersion]   Materialised plugin version (default: read from plugin.json)
 * @param {string} [options.settingsPath]    Claude user settings the enablement check reads
 *                                           (default ~/.claude/settings.json)
 * @param {boolean} [options.requireRegister] Exit non-zero when registration cannot run
 * @param {(msg: string) => void} [options.warn] Warning sink (default: console.warn)
 * @returns {Promise<RegisterClaudeResult>}
 */
export async function registerClaude({
  root = PACKAGE_ROOT,
  claudeBin = DEFAULT_CLAUDE_BIN,
  dryRun = false,
  manifest,
  pluginVersion,
  settingsPath = DEFAULT_SETTINGS_PATH,
  requireRegister = false,
  warn = DEFAULT_WARN,
} = {}) {
  const { manifest: manifestObj, path: manifestPath } =
    manifest !== undefined ? { manifest, path: null } : await readMarketplaceManifest(root);
  const { marketplace, plugin } = parseMarketplaceManifest(manifestObj, manifestPath ?? "generated manifest");
  const pluginId = `${plugin}@${marketplace}`;
  const version = pluginVersion ?? (await readMaterialisedPluginVersion(root, manifestObj));
  const home = resolve(root);

  const summary = /** @type {RegisterClaudeResult} */ ({ marketplace, plugin, commands: [], dryRun, registered: true, enabled: null, skipped: [] });
  console.log(`Registering plugin "${pluginId}" with Claude Code (via ${claudeBin})…`);

  const manualCommands = [
    `${claudeBin} plugin marketplace add ${home}`,
    `${claudeBin} plugin install ${pluginId} -y`,
  ];

  if (dryRun) {
    console.log("  would query: claude plugin marketplace list --json   (add vs marketplace update by state)");
    console.log("  would query: claude plugin list --json               (install vs plugin update by version)");
    console.log(`  would run: ${manualCommands[0]}  (or "${claudeBin} plugin marketplace update ${marketplace}" when already registered)`);
    console.log(`  would run: ${manualCommands[1]}  (or "${claudeBin} plugin update ${plugin}" when a newer version is materialised)`);
    console.log("(dry-run — no Claude Code state written)");
    return summary;
  }

  // Reject unusable CLIs up-front instead of letting registration appear to
  // succeed: older Claude Code builds treat `claude plugin …` as a chat prompt.
  const probe = await probePluginSupport(claudeBin);
  if (!probe.ok) {
    warn(
      `Claude Code CLI "${claudeBin}" ${probe.message} — the plugin is materialised but NOT registered with Claude Code. ` +
        `Complete registration manually with:\n` +
        manualCommands.map((c) => `  ${c}`).join("\n"),
    );
    if (requireRegister) {
      throw new Error(
        `registration required (--require-register) but the Claude Code CLI cannot drive it — run the commands above and re-run`,
      );
    }
    summary.registered = false;
    return summary;
  }

  // Decide the sequence from the live state; unreadable state falls back to
  // the idempotent add/install (which the CLI itself short-circuits).
  const marketPresent = await marketplaceRegistered(claudeBin, marketplace);
  const installed = await installedPluginVersion(claudeBin, pluginId);

  if (marketPresent) {
    summary.commands.push(["plugin", "marketplace", "update", marketplace]);
  } else {
    summary.commands.push(["plugin", "marketplace", "add", home]);
  }

  if (installed == null) {
    summary.commands.push(["plugin", "install", pluginId, "-y"]);
  } else if (version != null && installed === version) {
    summary.skipped.push(`plugin install ${pluginId} — already installed at ${installed}`);
    summary.skipped.push(`plugin update ${plugin} — installed version matches the materialised version`);
  } else {
    summary.skipped.push(`plugin install ${pluginId} — already installed (updating ${installed} → ${version ?? "materialised"})`);
    summary.commands.push(["plugin", "update", plugin, "-y"]);
  }

  for (const args of summary.commands) {
    console.log(`  ${claudeBin} ${args.join(" ")}`);
    await runClaudeCommand(claudeBin, args);
  }
  // The commands exiting 0 does not mean the plugin loads: a manifest Claude
  // rejects still installs and updates cleanly. Claiming success there would
  // hide that every skill and agent in the plugin is unavailable.
  const load = await pluginLoadVerdict(claudeBin, pluginId);
  if (load.verdict === "failed") {
    throw new Error(
      `plugin "${pluginId}" is installed but Claude Code reports it as failed to load: ${load.errors.join("; ")} — ` +
        `every skill and agent in the plugin stays unavailable until the manifest loads; fix it and re-run`,
    );
  }
  // No verdict is not a success either: an unreadable list or a list that omits
  // the plugin leaves its load state unconfirmed, so warn instead of claiming
  // the plugin is installed and working.
  if (load.verdict === "unknown") {
    warn(
      `could not read "${claudeBin} plugin list --json", so the plugin's load state is unconfirmed — ` +
        `verify with "${claudeBin} plugin list" (restart Claude Code to apply)`,
    );
  } else if (load.verdict === "not-listed") {
    warn(
      `"${pluginId}" is not in "${claudeBin} plugin list --json" after registration, so it may not have registered — ` +
        `verify with "${claudeBin} plugin list" (restart Claude Code to apply)`,
    );
  } else {
    // Installed but disabled is a plugin that loads nothing: Claude Code gates
    // every skill and agent on the user's enabledPlugins entry, and the install
    // path above skips a same-version re-install as "already installed", so
    // this is the only place that state is reported.
    const enabled = (await readJsonObject(settingsPath, warn)).enabledPlugins?.[pluginId] === true;
    summary.enabled = enabled;
    if (enabled) {
      console.log(
        `Installed and enabled — verify with "claude plugin list" / "claude plugin details ${plugin}" (restart Claude Code to apply).`,
      );
    } else {
      warn(
        `"${pluginId}" is installed but not enabled in ${settingsPath} — Claude Code loads nothing from a disabled plugin; ` +
          `enable it with "${claudeBin} plugin enable ${pluginId}" and restart Claude Code`,
      );
    }
  }
  return summary;
}
// ─── Uninstall ───────────────────────────────────────────────────────────────

/**
 * Result of removing the Claude Code install, returned by uninstallClaude.
 * @typedef {object} UninstallClaudeResult
 * @property {string} output
 * @property {string} marketplaceRoot
 * @property {string | null} marketplace The marketplace name, when the install could still name it
 * @property {string | null} plugin
 * @property {string | null} pluginId
 * @property {"removed" | "absent" | "incomplete"} status `absent` means neither files
 *   nor a registration named by the manifest were there; `incomplete` means something
 *   could not be undone and is reported with the command that finishes the job
 * @property {boolean} installed Whether the plugin directory existed
 * @property {boolean | null} registered Whether Claude Code still listed the plugin or its
 *   marketplace; null when that state was not read (dry run, or no manifest to name them)
 * @property {string[]} removed Paths and settings entries removed, or planned
 * @property {string[][]} commands The claude plugin commands that ran, or would run
 * @property {{ path: string, action: string, removed: string[] } | null} settings
 * @property {{ path: string, action: string } | null} instructions
 * @property {string[]} warnings
 * @property {boolean} dryRun
 */

/**
 * Remove the Claude Code install — the inverse of `install claude`.
 *
 * Every step undoes one of the install's steps, in reverse:
 *
 *   1. deregister through the `claude plugin` CLI (plugin uninstall, then
 *      marketplace remove), decided by STATE the way registration is, so a
 *      second run has nothing to send;
 *   2. remove the settings entries the install declared — only those, so
 *      personal config and entries the user added survive;
 *   3. remove the managed section of the user's memory file, leaving the rest;
 *   4. delete the plugin directory and the marketplace manifest, which together
 *      are the whole install.
 *
 * The names each step addresses come from the marketplace manifest the install
 * wrote. Without it there is nothing left to deregister and nothing to
 * attribute, so the run reports `absent` (or warns) rather than guessing at
 * entries in the user's settings. Nothing that was not installed is touched.
 *
 * @param {object} options
 * @param {string} [options.root]            Package root carrying the claude/settings.json template
 * @param {string} [options.output]          Plugin dir (default ~/.agent-cortex/claude); its parent is
 *                                           the marketplace root the install registered
 * @param {string} [options.settingsPath]    Claude user settings whose declared entries are removed
 * @param {string} [options.instructionsPath] Claude user memory holding the managed section
 * @param {string} [options.claudeBin]       The `claude` executable (default: `claude` from PATH)
 * @param {boolean} [options.dryRun]         Report the plan without writing or spawning
 * @param {(msg: string) => void} [options.warn] Warning sink, also collected in `warnings`
 * @returns {Promise<UninstallClaudeResult>}
 */
export async function uninstallClaude({
  root = PACKAGE_ROOT,
  output,
  settingsPath,
  instructionsPath,
  claudeBin = DEFAULT_CLAUDE_BIN,
  dryRun = false,
  warn = DEFAULT_WARN,
} = {}) {
  const out = output ?? DEFAULT_OUTPUT;
  if (resolve(out) === resolve(root)) {
    throw new Error(`refusing to remove the package root ${out} — that is a checkout, not a materialised install`);
  }
  // The user's Claude config belongs to the default install only, exactly as on
  // the install side: `--output` is the generate-only form there, so an explicit
  // output is treated as the library/test seam and leaves ~/.claude alone unless
  // a target is passed explicitly.
  const isDefaultInstall = output === undefined;
  const marketplaceRoot = dirname(out);
  const manifestPath = join(marketplaceRoot, ".claude-plugin", "marketplace.json");

  const warnings = /** @type {string[]} */ ([]);
  const warnSink = (/** @type {string} */ msg) => {
    warnings.push(msg);
    warn(msg);
  };

  const installed = await isDirectory(out);
  const names = await readInstallNames(manifestPath, warnSink);
  const pluginId = names === null ? null : `${names.plugin}@${names.marketplace}`;

  const summary = /** @type {UninstallClaudeResult} */ ({
    output: out,
    marketplaceRoot,
    marketplace: names?.marketplace ?? null,
    plugin: names?.plugin ?? null,
    pluginId,
    status: "absent",
    installed,
    registered: null,
    removed: [],
    commands: [],
    settings: null,
    instructions: null,
    warnings,
    dryRun,
  });

  // Names drive every remaining step: without them there is nothing this run can
  // attribute to the install, so an existing directory is reported and left
  // rather than deleted without undoing what it registered.
  const manifestPresent = await isFile(manifestPath);
  if (names === null) {
    if (installed || manifestPresent) {
      const message =
        `cannot identify the install: no readable marketplace manifest at ${manifestPath} — ` +
        `nothing was removed. Remove the plugin by hand with "claude plugin uninstall <plugin>@<marketplace>" ` +
        `and delete ${out}`;
      warnSink(message);
      summary.status = "incomplete";
    }
    return summary;
  }

  // The guard above proves the install can name itself.
  const installId = /** @type {string} */ (pluginId);
  const declared = { enabledPlugins: [installId], extraKnownMarketplaces: [names.marketplace] };

  if (!dryRun) {
    const probe = await probePluginSupport(claudeBin);
    if (!probe.ok) {
      const message =
        `Claude Code CLI "${claudeBin}" ${probe.message} — the plugin files and settings entries are left in place. ` +
        `Deregister by hand with:\n  ${claudeBin} plugin uninstall ${pluginId} -y\n` +
        `  ${claudeBin} plugin marketplace remove ${names.marketplace}\nthen re-run`;
      warnSink(message);
      summary.status = "incomplete";
      return summary;
    }
  }

  /**
   * Run one deregistration command. A CLI that rejects it leaves its
   * registration in place, so the run stops and reports what survived instead
   * of throwing: a throw would abort the report and hide the state the user
   * needs to finish the job by hand.
   * @param {string[]} args The deregistration command that ran
   * @param {string[][]} remaining The steps still outstanding after it
   * @returns {Promise<string | null>} The warning to report, or null on success
   */
  const deregister = async (args, remaining) => {
    try {
      await runClaudeCommand(claudeBin, args);
      return null;
    } catch (err) {
      const steps = [args, ...remaining].map((step) => `  ${claudeBin} ${step.join(" ")}`).join("\n");
      return (
        `${/** @type {Error} */ (err).message} — the plugin directory ${out}, the marketplace manifest ` +
        `${manifestPath} and every settings entry the install declared are left in place so the next run can retry. ` +
        `Finish the deregistration by hand with:\n${steps}\nthen re-run`
      );
    }
  };

  // Deregister by state, the inverse order of registration (the plugin lives in
  // the marketplace, so it goes first). A dry run prints the same sequence
  // without querying, matching the install's dry-run.
  let registered = false;
  if (dryRun) {
    summary.commands.push(["plugin", "uninstall", installId, "-y"], ["plugin", "marketplace", "remove", names.marketplace]);
    registered = true;
  } else {
    if ((await installedPluginVersion(claudeBin, installId)) !== null) {
      const args = ["plugin", "uninstall", installId, "-y"];
      const warning = await deregister(args, [["plugin", "marketplace", "remove", names.marketplace]]);
      if (warning !== null) {
        warnSink(warning);
        summary.status = "incomplete";
        summary.registered = registered;
        return summary;
      }
      summary.commands.push(args);
      registered = true;
    }
    if (await marketplaceRegistered(claudeBin, names.marketplace)) {
      const args = ["plugin", "marketplace", "remove", names.marketplace];
      const warning = await deregister(args, []);
      if (warning !== null) {
        warnSink(warning);
        summary.status = "incomplete";
        summary.registered = registered;
        return summary;
      }
      summary.commands.push(args);
      registered = true;
    }
    summary.registered = registered;
  }

  const settings =
    isDefaultInstall || settingsPath !== undefined
      ? await uninstallSettings({ root, target: settingsPath ?? DEFAULT_SETTINGS_PATH, declared, dryRun, warn: warnSink })
      : null;
  summary.settings = settings;
  if (settings !== null && settings.removed.length > 0) {
    summary.removed.push(...settings.removed.map((entry) => `${entry} from ${settings.path}`));
  }

  const instructions =
    isDefaultInstall || instructionsPath !== undefined
      ? await uninstallInstructions({ target: instructionsPath ?? DEFAULT_INSTRUCTIONS_PATH, dryRun })
      : null;
  summary.instructions = instructions;
  if (instructions !== null && instructions.action !== "unchanged" && instructions.action !== "skipped-unmanaged") {
    summary.removed.push(`the agent-cortex section of ${instructions.path}`);
  }

  if (installed) summary.removed.push(out);
  if (manifestPresent) summary.removed.push(manifestPath);
  if (!dryRun) {
    if (installed) await rm(out, { recursive: true, force: true });
    if (manifestPresent) {
      await rm(manifestPath, { force: true });
      await removeDirIfEmpty(dirname(manifestPath));
    }
  }

  const somethingToUndo = installed || manifestPresent || registered || summary.removed.length > 0;
  summary.status = somethingToUndo ? "removed" : "absent";
  return summary;
}

/**
 * The marketplace and plugin names the install's manifest declares, or null when
 * there is no readable manifest. A manifest that exists but cannot be parsed is a
 * failure to report, never a silent fall back to guessing names.
 * @param {string} manifestPath
 * @param {Warn} warn
 * @returns {Promise<{ marketplace: string, plugin: string } | null>}
 */
async function readInstallNames(manifestPath, warn) {
  const raw = await readFileMaybe(manifestPath);
  if (raw === null) return null;
  /** @type {any} */
  let manifest;
  try {
    manifest = JSON.parse(raw);
  } catch (err) {
    warn(`${manifestPath} is not valid JSON (${/** @type {Error} */ (err).message})`);
    return null;
  }
  try {
    return parseMarketplaceManifest(manifest, manifestPath);
  } catch (err) {
    warn(/** @type {Error} */ (err).message);
    return null;
  }
}

/**
 * Remove a directory when the removal left it empty — the marketplace manifest
 * lives in one, and an empty one is a leftover the user did not create.
 * @param {string} dir
 * @returns {Promise<void>}
 */
async function removeDirIfEmpty(dir) {
  try {
    if ((await readdir(dir)).length === 0) await rm(dir, { recursive: true, force: true });
  } catch {
    // Not there, or not readable: either way it is not ours to report.
  }
}
