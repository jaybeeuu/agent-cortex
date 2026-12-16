// Shared composer: reads a composable agent directory (agents/<name>/) and emits
// the harness-specific agent content defined by agents/README.md. The Claude and pi
// install-time generators (bin/installers/claude.mjs, bin/installers/pi.mjs) compose
// from here, so the composable dirs are the single source of truth and the generated
// files stay in lockstep.
//
// Composition per the agents/README.md contract:
//   1. {{SECTION:name}} is replaced with <dir>/<harness>/<name>.md content.
//   2. {{CAPABILITY:key}} is replaced with the harness column of token-map.json.
//   3. {{PATH:arg}} with a named key resolves through token-map.json's paths
//      table; anything else is a relative path and stays verbatim, except that
//      installers resolve it against the plugin root and map a `skills/…` row
//      onto the tree that harness stages skills in (token-map.json `layouts`).
// Substitution order is SECTION → CAPABILITY → PATH (matches extensions/agent-modes).
// Missing sections, unknown capability keys, or schema-invalid frontmatter are
// hard errors: a committed generated file must never ship a literal token or a
// silently dropped section.
//
// The tool set is authored once per agent, in <dir>/tools.json, and never in a
// harness frontmatter.json: it is what the agent can do, not harness metadata,
// and a list authored twice drifts. composeAgent reads it here and returns it as
// `tools`, so a caller translates one authored list into its own harness.
//
// Options (both installers pass `pluginRoot` and `resolveRelativePaths`; pi also
// passes `dropNullTools`):
//   dropNullTools          replace null-mapped capability tokens with an empty
//                          string and warn instead of throwing (pi's prose rule
//                          per the token-map contract)
//   pluginRoot             override the plugin_root used for resolved paths
//                          (installers compute it from the actual install layout)
//   resolveRelativePaths   non-keyed {{PATH:...}} args resolve to pluginRoot/arg
//                          (a `skills/…` row mapped onto the harness's staged
//                          skills shape) instead of staying verbatim (install
//                          time; without it they stay bare for runtime resolution)
//   warn                   callback for drop/omit warnings (default: no-op; the
//                          pi installer collects them into its result)
//
// Zero dependencies so it runs on the CI Node (20) and local Node alike.

import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

/** @typedef {{ base: string, relative: string }} PathSpec */

/**
 * One harness's binding for a capability: its name there, and what the harness
 * actually exposes (`tool` — model-callable, legal in a tool list; `command` —
 * invoked directly by the user or agent, prose only; `agent` — a collaborator
 * that receives work, prose only).
 * @typedef {{ name: string, type: "tool" | "command" | "agent" }} CapabilityBinding
 */

/**
 * Parsed token-map.json. `capabilities` maps a canonical capability key to its
 * per-harness binding (null = the harness has no equivalent); `paths` maps a
 * path key to its per-harness spec (a literal string, or a {base, relative} pair
 * resolved recursively through the same table).
 * @typedef {object} TokenMap
 * @property {number} [version]
 * @property {Record<string, Record<string, CapabilityBinding | null>>} capabilities
 * @property {Record<string, Record<string, string | PathSpec>>} paths
 * @property {Record<string, Record<string, string>>} [layouts]
 * @property {{ default: string, profiles: Record<string, { handoff: string }> }} [implementers]
 */

/**
 * Options shared by the composer entry points.
 * @typedef {object} ComposeOptions
 * @property {boolean} [dropNullTools]
 * @property {string} [pluginRoot]
 * @property {boolean} [resolveRelativePaths]
 * @property {TokenMap} [tokenMap] Install-time bound map to use instead of re-reading token-map.json
 * @property {(message: string) => void} [warn]
 * @property {string} [context]
 */

/**
 * Parsed and schema-checked harness frontmatter.json.
 * @typedef {object} AgentFrontmatter
 * @property {string} name
 * @property {string} description
 * @property {string} [model]
 * @property {string} [argumentHint]
 */

/**
 * Parsed and schema-checked authored tool set (`agents/<name>/tools.json`).
 * @typedef {object} AgentToolSet
 * @property {string[]} tools  Canonical capability keys, or the all-tools sentinel
 * @property {string[]} skills Skill directories the agent loads, repo-relative
 */

/**
 * A composed agent: its frontmatter, its authored tool set, and the substituted body.
 * @typedef {AgentFrontmatter & AgentToolSet & { body: string }} ComposedAgent
 */

/**
 * True when a path exists (stat succeeds).
 * @param {string} p
 * @returns {Promise<boolean>}
 */
async function pathExists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * The one sentinel an authored tool set may carry instead of tool names: it
 * means every tool the session has (agents/README.md). The installers resolve it
 * by omitting the `tools:` line, so a literal `*` never reaches a harness.
 */
export const ALL_TOOLS = "*";

/**
 * True when one authored entry names the all-tools sentinel.
 *
 * Padding is ignored: `"* "` and `" *"` are the sentinel. Whitespace carries no
 * meaning in a JSON or YAML scalar, and the runtime side
 * (extensions/agent-modes/discover.ts) trims the same authored value — reading
 * the padded form as a tool name here would render a literal `*` that a harness
 * treats as every tool, so one authored value would mean two things.
 *
 * scripts/validate-agent-dir.mjs imports this, so the repository validator and
 * both installers cannot drift apart. The extension keeps its own copy only
 * because a staged pi package ships `extensions/` without `scripts/`.
 *
 * @param {string} tool
 * @returns {boolean}
 */
export function isAllToolsEntry(tool) {
  return tool.trim() === ALL_TOOLS;
}

/**
 * True when a resolved tool list is the all-tools sentinel.
 * @param {readonly string[]} tools
 * @returns {boolean}
 */
export function isAllTools(tools) {
  return tools.length === 1 && isAllToolsEntry(tools[0]);
}

/**
 * True when any entry names the sentinel, alone or beside tool names.
 * @param {readonly string[]} tools
 * @returns {boolean}
 */
function mentionsAllTools(tools) {
  return tools.some(isAllToolsEntry);
}

// ─── Token substitution ──────────────────────────────────────────────────────

const CAPABILITY_RE = /\{\{CAPABILITY:([^}]+)\}\}/g;
const PATH_RE = /\{\{PATH:([^}]+)\}\}/g;

/** @returns {void} */
function noop() {}

/**
 * Substitute {{CAPABILITY:...}} and {{PATH:...}} tokens in arbitrary content
 * (agent bodies, skill files) against one harness column of token-map.json.
 *
 * - CAPABILITY: unknown key → throw (the map must stay complete); null mapping →
 *   drop with a warning when `dropNullTools`, otherwise throw. Prose never
 *   consults the binding's kind: a command is named in prose exactly as a tool is.
 * - PATH: named key → resolve through the paths table (plugin_root overridable);
 *   non-keyed → join(pluginRoot, arg) when `resolveRelativePaths`, else verbatim.
 *   A non-keyed `skills/…` arg is mapped onto the harness's staged shape first
 *   (see stagedRelativePath).
 * - SECTION tokens are *not* handled here — the agent composer resolves them from
 *   the harness's section files before calling this.
 *
 * @param {string} content  Source text containing {{CAPABILITY:...}}/{{PATH:...}} tokens
 * @param {string} harness  Harness id: "claude" | "pi"
 * @param {TokenMap} tokenMap Parsed token-map.json (from loadTokenMap)
 * @param {ComposeOptions} [options]  { dropNullTools, pluginRoot, resolveRelativePaths, warn, context }
 * @returns {string}
 */
export function substituteTokens(content, harness, tokenMap, options = {}) {
  const { dropNullTools = false, pluginRoot, resolveRelativePaths = false, warn = noop, context = "" } = options;
  const ctx = context ? `${context}: ` : "";

  // 2. {{CAPABILITY:key}} → token-map.json capabilities.<key>.<harness>.name
  content = content.replace(CAPABILITY_RE, (_token, key) => {
    const entry = tokenMap.capabilities[key];
    if (!entry) throw new Error(`${ctx}unknown capability token {{CAPABILITY:${key}}} — extend token-map.json`);
    const binding = entry[harness];
    if (binding == null) {
      if (dropNullTools) {
        warn(`capability token {{CAPABILITY:${key}}} has no ${harness} mapping — dropped`);
        return "";
      }
      throw new Error(`${ctx}capability token {{CAPABILITY:${key}}} has no ${harness} mapping (null) — drop the token in agent.md first`);
    }
    return binding.name;
  });

  // 3. {{PATH:arg}} → named keys via token-map.json paths; relative paths verbatim
  //    (or resolved against pluginRoot when the installer option is set)
  content = content.replace(PATH_RE, (_token, arg) =>
    resolvePath(arg, harness, tokenMap, { pluginRoot, resolveRelativePaths }),
  );

  return content;
}

/**
 * Compose the harness-specific agent content from a composable agent directory.
 *
 * @param {string} root    Package root (contains agents/ and token-map.json)
 * @param {string} name    Agent directory name (e.g. "ralph", "plan")
 * @param {string} harness Harness id: "claude" | "pi"
 * @param {ComposeOptions} [options]
 * @returns {Promise<ComposedAgent>}
 */
export async function composeAgent(root, name, harness, options = {}) {
  const { dropNullTools = false, pluginRoot, resolveRelativePaths = false, warn = noop } = options;
  const agentDir = join(root, "agents", name);
  const frontmatter = await parseFrontmatter(join(agentDir, harness, "frontmatter.json"), name, harness);
  const toolSet = await loadToolSet(root, name);
  const tokenMap = options.tokenMap ?? (await loadTokenMap(root));

  let body = await readFile(join(agentDir, "agent.md"), "utf-8");

  // 1. {{SECTION:name}} → <harness>/<name>.md (may itself contain CAPABILITY/PATH
  //    tokens). Single pass over the original body — inserted section content
  //    is never rescanned (same semantics as the sync replace()).
  const sectionRe = /\{\{SECTION:([^}]+)\}\}/g;
  let out = "";
  let last = 0;
  for (let m = sectionRe.exec(body); m; m = sectionRe.exec(body)) {
    const section = m[1];
    const sectionPath = join(agentDir, harness, `${section}.md`);
    if (!(await pathExists(sectionPath))) {
      throw new Error(`agent "${name}": missing section "${section}" for harness "${harness}" (${sectionPath})`);
    }
    out += body.slice(last, m.index) + (await readFile(sectionPath, "utf-8")).trim();
    last = m.index + m[0].length;
  }
  body = out + body.slice(last);

  // 2. + 3. CAPABILITY/PATH substitution (contextualised for error messages)
  body = substituteTokens(body, harness, tokenMap, {
    dropNullTools,
    pluginRoot,
    resolveRelativePaths,
    warn,
    context: `agent "${name}"`,
  });

  return { ...frontmatter, ...toolSet, body: body.trim() };
}

// ─── Frontmatter ─────────────────────────────────────────────────────────────

const REQUIRED_FIELDS = ["name", "description"];
const KNOWN_OPTIONAL_FIELDS = ["model", "argumentHint"];

/**
 * The field that moved out of the frontmatter into the authored tool set. It is
 * named here rather than left to the generic unknown-field error, so the error
 * says where the list now lives.
 */
const MOVED_TOOL_FIELD = "tools";

// ─── Tool set ────────────────────────────────────────────────────────────────

/**
 * Parse and schema-check an authored tool set (`agents/<name>/tools.json`).
 *
 * `tools` is the agent's capability set — canonical capability keys, or the
 * single all-tools sentinel — and is never harness metadata, so it exists once
 * per agent. `skills` records the skill directories whose files the agent's own
 * instructions tell it to load, which is what lets a check walk the text that
 * names tools and compare it with this list.
 *
 * @param {string} root Package root (contains agents/)
 * @param {string} name Agent directory name
 * @returns {Promise<AgentToolSet>}
 */
export async function loadToolSet(root, name) {
  const path = join(root, "agents", name, "tools.json");
  let raw;
  try {
    raw = await readFile(path, "utf-8");
  } catch {
    throw new Error(`agent "${name}": missing ${path} — the agent's tool set is authored once, in tools.json`);
  }
  /** @type {Record<string, unknown>} */
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`agent "${name}": invalid JSON in ${path}: ${/** @type {Error} */ (err).message}`);
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error(`agent "${name}": ${path} must be a JSON object`);
  }
  const tools = parsed.tools;
  if (!Array.isArray(tools) || tools.length === 0 || !tools.every((t) => typeof t === "string" && t !== "")) {
    throw new Error(`agent "${name}": ${path} tools must be a non-empty array of strings`);
  }
  // Same sentinel rule as the installers and the validator: `"*"` means every
  // tool the session has and cannot be combined with names, because each
  // installer carries it by omitting the rendered `tools:` line.
  if (mentionsAllTools(tools) && !isAllTools(tools)) {
    throw new Error(`agent "${name}": ${path} tools must be ["*"] or a list of tool names — "*" cannot be combined`);
  }
  const skills = parsed.skills;
  if (!Array.isArray(skills) || !skills.every((s) => typeof s === "string" && s !== "")) {
    throw new Error(`agent "${name}": ${path} skills must be an array of skill directory names`);
  }
  for (const key of Object.keys(parsed)) {
    if (key !== "tools" && key !== "skills") {
      throw new Error(`agent "${name}": ${path} unknown field "${key}" — the tool set names tools and skills only`);
    }
  }
  return { tools: /** @type {string[]} */ (tools), skills: /** @type {string[]} */ (skills) };
}

/**
 * Parse and schema-check a harness frontmatter.json (strict, per agents/README.md).
 * @param {string} path
 * @param {string} name
 * @param {string} harness
 * @returns {Promise<AgentFrontmatter>}
 */
async function parseFrontmatter(path, name, harness) {
  const raw = await readFile(path, "utf-8");
  /** @type {Record<string, unknown>} */
  let fm;
  try {
    fm = JSON.parse(raw);
  } catch (err) {
    throw new Error(`agent "${name}": invalid JSON in ${path}: ${/** @type {Error} */ (err).message}`);
  }
  if (typeof fm !== "object" || fm === null) {
    throw new Error(`agent "${name}": ${path} must be a JSON object`);
  }
  if (MOVED_TOOL_FIELD in fm) {
    throw new Error(
      `agent "${name}": ${path} carries "${MOVED_TOOL_FIELD}" — the tool set is authored once, in agents/${name}/tools.json`,
    );
  }
  for (const field of REQUIRED_FIELDS) {
    if (!(field in fm)) throw new Error(`agent "${name}": ${path} missing required field "${field}" (harness ${harness})`);
  }
  if (typeof fm.name !== "string" || fm.name.trim() === "") throw new Error(`agent "${name}": ${path} name must be a non-empty string`);
  if (typeof fm.description !== "string" || fm.description.trim() === "") throw new Error(`agent "${name}": ${path} description must be a non-empty string`);
  for (const key of Object.keys(fm)) {
    if (![...REQUIRED_FIELDS, ...KNOWN_OPTIONAL_FIELDS].includes(key)) {
      throw new Error(`agent "${name}": ${path} unknown field "${key}" — strict schema per agents/README.md`);
    }
  }
  return {
    name: fm.name,
    description: fm.description,
    ...(typeof fm.model === "string" ? { model: fm.model } : {}),
    ...(typeof fm.argumentHint === "string" ? { argumentHint: fm.argumentHint } : {}),
  };
}

// ─── Path resolution ─────────────────────────────────────────────────────────

/**
 * Map a repository-relative path onto the tree the harness stages it in.
 *
 * The repository nests every skill one group deep (skills/<group>/<name>/…), so
 * an authored `skills/…` row is written in that grouped form. An installer that
 * stages skills flat — Claude Code's plugin scan discovers skills/<name>/SKILL.md
 * directly under skills/ — drops the group segment, and a row that kept it would
 * name a directory the install does not have. The shape is a harness fact, read
 * from token-map.json's layouts table, so a harness that stages skills
 * differently needs no change here.
 *
 * @param {string} arg  Non-keyed {{PATH:...}} argument
 * @param {string} harness
 * @param {TokenMap} tokenMap
 * @returns {string}
 */
function stagedRelativePath(arg, harness, tokenMap) {
  const segments = arg.split("/");
  if (segments[0] !== "skills") return arg;
  // Every install ships a skill as a directory below skills/, so a shorter arg
  // names nothing it can contain: fail now rather than render a dead row.
  if (segments.length < 3) {
    throw new Error(
      `{{PATH:${arg}}} is not a staged path — a skill row is authored as skills/<group>/<name>/<file>`,
    );
  }
  if (tokenMap.layouts?.skills?.[harness] !== "flat") return arg;
  return [segments[0], segments[2], ...segments.slice(3)].join("/");
}

/**
 * Resolve a {{PATH:...}} argument for a harness's generated output.
 * Named keys resolve through token-map.json's paths table (recursively for
 * {base, relative} specs); non-keyed args are relative paths, kept verbatim —
 * the installer beads own precise runtime path resolution (see token-map.README.md).
 * With the installer options (`pluginRoot`, `resolveRelativePaths`) the
 * plugin_root base and bare relative paths resolve against the actual install
 * layout instead, and a `skills/…` row is mapped onto that layout.
 * @param {string} arg
 * @param {string} harness
 * @param {TokenMap} tokenMap
 * @param {ComposeOptions} [opts]
 * @returns {string}
 */
function resolvePath(arg, harness, tokenMap, opts = {}) {
  const entry = tokenMap.paths?.[arg];
  if (!entry) {
    if (opts.resolveRelativePaths && opts.pluginRoot) {
      return join(opts.pluginRoot, stagedRelativePath(arg, harness, tokenMap));
    }
    return arg;
  }

  const spec = entry[harness];
  if (typeof spec === "string") {
    if (arg === "plugin_root" && opts.pluginRoot) return opts.pluginRoot;
    return spec;
  }
  if (spec && typeof spec === "object" && typeof spec.base === "string" && typeof spec.relative === "string") {
    return join(resolvePath(spec.base, harness, tokenMap, opts), spec.relative);
  }
  throw new Error(`unresolvable {{PATH:${arg}}} for harness "${harness}" — extend token-map.json`);
}

/**
 * Translate a frontmatter tool list into one harness's tool names.
 *
 * Canonical keys resolve through token-map.json's capabilities table; a null
 * mapping means the harness has no equivalent and the entry is omitted (the
 * contract's tool-list rule), without a warning: an agent's tool set is one list
 * for every harness, so a harness-only row is the normal case and not a defect.
 * The all-tools sentinel `"*"` passes through untouched for the renderer to
 * resolve; a name that is not a canonical key passes through untouched (it may
 * be a native tool, e.g. pi's fetch_content). Mirrors the runtime translation in
 * extensions/agent-modes/discover.ts.
 *
 * A capability whose binding is not a `tool` throws instead of resolving: a
 * command or an agent is not model-callable, so rendering `request_flush` or the
 * implementer into a tool list would hand the harness a name it cannot call.
 * Omitting it silently would hide the defect the same way an absent tool hides
 * it, so the error names the canonical key the map is keyed by.
 *
 * @param {string[]} tools  Capability keys from an authored tools.json
 * @param {TokenMap} tokenMap Parsed token-map.json (from loadTokenMap)
 * @param {string} harness  Harness id: "claude" | "pi"
 * @param {ComposeOptions} [options]  { warn }
 * @returns {string[]}
 */
export function translateToolList(tools, tokenMap, harness, { warn = noop } = {}) {
  const out = [];
  for (const tool of tools) {
    if (isAllToolsEntry(tool)) {
      // Normalised, so a padded sentinel cannot survive as a tool name.
      out.push(ALL_TOOLS);
      continue;
    }
    const mapping = tokenMap.capabilities[tool];
    if (mapping === undefined) {
      out.push(tool);
      continue;
    }
    const binding = mapping[harness];
    if (binding == null) continue;
    if (binding.type !== "tool") {
      throw new Error(
        `capability "${tool}" is a ${harness} ${binding.type} (${binding.name}) and cannot appear in a tool list — a ${binding.type} is not model-callable`,
      );
    }
    out.push(binding.name);
  }
  return out;
}

// ─── Token map ───────────────────────────────────────────────────────────────

/**
 * Load token-map.json from the package root; missing/incomplete maps hard-fail.
 *
 * The capabilities table is shape-checked here because every consumer resolves
 * through it: a row's harness value is either null or {name, type}, with no
 * string shorthand. A bare string would resolve to a name with no kind, and a
 * capability of unknown kind cannot be refused in a tool list — the one rule
 * that keeps a command out of one. Failing at load keeps the shorthand from
 * coming back through any entry point.
 * @param {string} root
 * @returns {Promise<TokenMap>}
 */
export async function loadTokenMap(root) {
  const path = join(root, "token-map.json");
  let raw;
  try {
    raw = await readFile(path, "utf-8");
  } catch {
    throw new Error(`missing ${path} — the composer requires token-map.json`);
  }
  const parsed = JSON.parse(raw);
  if (!parsed.capabilities || !parsed.paths) {
    throw new Error(`${path}: expected "capabilities" and "paths" tables`);
  }
  for (const [key, row] of Object.entries(parsed.capabilities)) {
    if (typeof row !== "object" || row === null) {
      throw new Error(`${path}: capability "${key}" must be an object of per-harness bindings or null`);
    }
    for (const [harness, binding] of Object.entries(row)) {
      if (binding === null) continue;
      const b = /** @type {Record<string, unknown>} */ (binding);
      if (
        typeof b !== "object" ||
        typeof b.name !== "string" ||
        b.name === "" ||
        (b.type !== "tool" && b.type !== "command" && b.type !== "agent")
      ) {
        throw new Error(
          `${path}: capability "${key}" has an invalid ${harness} binding — expected null or { name, type: "tool" | "command" | "agent" }`,
        );
      }
    }
  }
  if (parsed.implementers !== undefined) {
    const implementers = parsed.implementers;
    if (
      typeof implementers !== "object" ||
      implementers === null ||
      typeof implementers.default !== "string" ||
      typeof implementers.profiles !== "object" ||
      implementers.profiles === null ||
      Array.isArray(implementers.profiles)
    ) {
      throw new Error(`${path}: "implementers" must carry a string default and a profiles object`);
    }
    for (const [name, profile] of Object.entries(implementers.profiles)) {
      const p = /** @type {Record<string, unknown>} */ (profile);
      if (typeof p !== "object" || p === null || typeof p.handoff !== "string" || p.handoff === "") {
        throw new Error(`${path}: implementer profile "${name}" must be an object with a non-empty handoff string`);
      }
    }
    if (!Object.hasOwn(implementers.profiles, implementers.default)) {
      throw new Error(`${path}: implementers.default "${implementers.default}" is not a listed profile`);
    }
  }
  return /** @type {TokenMap} */ (/** @type {unknown} */ (parsed));
}

/**
 * Bind the implementer capability to a named profile for one install.
 *
 * The default comes from token-map.json's `implementers.default`; an explicit
 * profile must be listed in `implementers.profiles`, otherwise the install is
 * refused. The returned copy carries the bound name on both harnesses, so every
 * consumer resolves {{CAPABILITY:implementer}} to the same profile and the staged
 * token-map.json records the binding.
 *
 * A fixture map with neither an implementer capability nor an implementers section
 * is left untouched (and refuses an explicit profile, since no profile is listed).
 *
 * @param {TokenMap} tokenMap
 * @param {string | undefined} requested
 * @returns {{ tokenMap: TokenMap, implementer: string | undefined }}
 */
export function bindImplementer(tokenMap, requested) {
  const section = tokenMap.implementers;
  const capability = tokenMap.capabilities?.implementer;
  if (section === undefined && capability === undefined) {
    if (requested !== undefined) {
      throw new Error(`unknown implementer profile "${requested}" — token-map.json defines no implementer profiles`);
    }
    return { tokenMap, implementer: undefined };
  }
  if (section === undefined) {
    throw new Error(`token-map.json has no "implementers" section — cannot bind {{CAPABILITY:implementer}}`);
  }
  const profile = requested ?? section.default;
  if (!Object.hasOwn(section.profiles, profile)) {
    const known = Object.keys(section.profiles).sort().join(", ");
    throw new Error(`unknown implementer profile "${profile}" — known profiles: ${known}`);
  }
  if (
    typeof capability !== "object" ||
    capability === null ||
    capability.claude?.type !== "agent" ||
    capability.pi?.type !== "agent"
  ) {
    throw new Error(`token-map.json capability "implementer" must be an agent on both harnesses`);
  }
  return {
    tokenMap: {
      ...tokenMap,
      capabilities: {
        ...tokenMap.capabilities,
        implementer: {
          claude: { ...capability.claude, name: profile },
          pi: { ...capability.pi, name: profile },
        },
      },
    },
    implementer: profile,
  };
}

/**
 * Read the implementer profile a previous stage recorded in an install's
 * token-map.json, so a refresh keeps the binding the user chose. A missing or
 * unreadable record yields undefined and the installer falls back to the default.
 * @param {string} output
 * @returns {Promise<string | undefined>}
 */
export async function readStagedImplementer(output) {
  try {
    const parsed = JSON.parse(await readFile(join(output, "token-map.json"), "utf-8"));
    const row = parsed?.capabilities?.implementer;
    const name = row?.claude?.name ?? row?.pi?.name;
    return typeof name === "string" && name !== "" ? name : undefined;
  } catch {
    return undefined;
  }
}