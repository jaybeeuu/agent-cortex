// `ctx feedback`: file one finding as a local markdown item, and never publish.
//
// The item's shape is defined once, in the shipped `feedback` skill's REFERENCE.md
// (`skills/review/feedback/REFERENCE.md`): five front-matter keys in a fixed order,
// then the three body sections. This module is the only renderer, so the skill and
// the command cannot drift into two definitions of the item.
//
// Three rules shape the code:
//
//   • **No network.** Nothing here imports a network module or calls the `fetch`
//     seam it accepts, and a test files an item in a process where no network
//     module resolves and no global network function exists.
//   • **No silent fallback.** A destination that cannot be used fails with the path
//     and the reason, names the setting it came from, and writes nothing.
//   • **Async only.** `bin/` and `scripts/` are scanned by `scripts/check-no-sync.mjs`.

import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { unquoteScalar } from "./yaml-scalar.mjs";

/** The environment variable that overrides the configured destination. */
export const DEST_ENV = "AGENT_CORTEX_FEEDBACK_DEST";
/** The config file, under the home directory, that names a destination. */
const CONFIG_FILE = join(".agent-cortex", "feedback.json");
/** The directory a run files into when nothing is configured. */
const DEFAULT_DIR = join(".agent-cortex", "feedback");
const SEVERITIES = ["low", "medium", "high"];

/**
 * One finding, as the command builds it.
 * @typedef {object} FeedbackItem
 * @property {string} title    The finding in one phrase; also the file name's slug source.
 * @property {string} date     ISO 8601 with the time, because two findings can share a day.
 * @property {string} source   Who or what filed it.
 * @property {string} area     The one component the finding is about.
 * @property {string} severity `low`, `medium` or `high`.
 * @property {string} message  The body: the three sections, rendered verbatim.
 */

/**
 * Where an item lands.
 * @typedef {object} FeedbackDestination
 * @property {"dir"} kind
 * @property {string} path    The directory, or a `dir:` path waiting to be created.
 * @property {string} source  The setting that chose it, for the report.
 */

/**
 * A refusal the caller can act on: a bad setting, or a destination that cannot be
 * used. `exitCode` distinguishes a usage mistake (2) from an I/O failure (1).
 */
export class FeedbackError extends Error {
  /** @param {string} message @param {{ exitCode?: number }} [options] */
  constructor(message, { exitCode = 1 } = {}) {
    super(message);
    this.name = "FeedbackError";
    this.exitCode = exitCode;
  }
}

/**
 * Expand a leading `~` so a documented `--dir ~/.agent-cortex/feedback` works even
 * when the caller's shell did not expand it.
 * @param {string} path
 * @param {string} homeDir
 * @returns {string}
 */
function expandHome(path, homeDir) {
  if (path === "~") return homeDir;
  return path.startsWith("~/") ? join(homeDir, path.slice(2)) : path;
}

/**
 * Read one `dir:` value, refusing every other scheme. `issues:` gets its own
 * message because it is the scheme the skill names as tempting.
 * @param {string} value
 * @param {string} setting    Where the value came from, for the message.
 * @param {string} homeDir
 * @returns {string} The directory path
 */
function parseDestination(value, setting, homeDir) {
  const trimmed = value.trim();
  if (trimmed.startsWith("issues:")) {
    throw new FeedbackError(
      `Refusing ${setting} = "${trimmed}": an issue is a published record, and filing a finding never ` +
        "publishes. Nothing was written.",
      { exitCode: 2 },
    );
  }
  if (!trimmed.startsWith("dir:")) {
    throw new FeedbackError(
      `Unsupported destination "${trimmed}" in ${setting}: a value is "dir:<path>". Nothing was written.`,
      { exitCode: 2 },
    );
  }
  const path = trimmed.slice("dir:".length).trim();
  if (path === "") {
    throw new FeedbackError(`Empty path in ${setting}: a value is "dir:<path>". Nothing was written.`, { exitCode: 2 });
  }
  return expandHome(path, homeDir);
}

/**
 * The destination a caller's own `--dir` names, so every command that takes the flag expands `~`
 * and labels the source the same way instead of resolving a path of its own.
 * @param {string} dir @param {string} homeDir @returns {FeedbackDestination}
 */
export function directoryDestination(dir, homeDir) {
  return { kind: "dir", path: expandHome(dir, homeDir), source: "--dir" };
}

/**
 * Resolve the destination, first match wins: the environment, then the config
 * file, then the default directory. A value that cannot be understood refuses the
 * run rather than falling through, so a typo can never quietly choose the default.
 * @param {Record<string, string | undefined>} [env]
 * @param {string} [homeDir]
 * @returns {Promise<FeedbackDestination>}
 */
export async function resolveDestination(env = process.env, homeDir = homedir()) {
  const fromEnv = env[DEST_ENV];
  if (typeof fromEnv === "string" && fromEnv.trim() !== "") {
    return { kind: "dir", path: parseDestination(fromEnv, DEST_ENV, homeDir), source: DEST_ENV };
  }

  const configPath = join(homeDir, CONFIG_FILE);
  const text = await readFile(configPath, "utf8").catch((err) => {
    if (/** @type {NodeJS.ErrnoException} */ (err).code === "ENOENT") return undefined;
    throw new FeedbackError(`Cannot read ${configPath}: ${/** @type {Error} */ (err).message}. Nothing was written.`);
  });
  if (text === undefined) {
    return { kind: "dir", path: join(homeDir, DEFAULT_DIR), source: "default" };
  }

  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new FeedbackError(
      `${configPath} is not JSON, so its destination cannot be read. Fix the file, then file the finding again.`,
      { exitCode: 2 },
    );
  }
  const dest = typeof parsed === "object" && parsed !== null ? /** @type {{ dest?: unknown }} */ (parsed).dest : undefined;
  if (typeof dest !== "string" || dest.trim() === "") {
    throw new FeedbackError(
      `${configPath} has no "dest" string: a value is { "dest": "dir:<path>" }. Nothing was written.`,
      { exitCode: 2 },
    );
  }
  return { kind: "dir", path: parseDestination(dest, configPath, homeDir), source: configPath };
}

// ─── The renderer ─────────────────────────────────────────────────────────────

// A caller's text is written as a YAML double-quoted scalar, because YAML has an
// escape for every character a body of caller text can hold: the quote, the
// backslash, and each control character that would otherwise split the line the
// front matter is made of. The reader below reverses exactly this set, and nothing
// else, so the value a file records is the value that was filed.
const CONTROL_ESCAPES = new Map([
  ["\0", "\\0"],
  ["\u0007", "\\a"],
  ["\b", "\\b"],
  ["\t", "\\t"],
  ["\n", "\\n"],
  ["\v", "\\v"],
  ["\f", "\\f"],
  ["\r", "\\r"],
  ["\u001b", "\\e"],
]);
const ESCAPE_CHARACTERS = new Map([
  ["\\", "\\"],
  ['"', '"'],
  ...new Map([...CONTROL_ESCAPES].map(([character, escape]) => [escape.slice(1), character])),
]);

/**
 * One character of a caller's text as it appears inside a double-quoted YAML
 * scalar: the character itself, or its escape.
 * @param {string} character
 * @returns {string}
 */
function escapeCharacter(character) {
  if (character === "\\") return "\\\\";
  if (character === '"') return '\\"';
  return CONTROL_ESCAPES.get(character) ?? `\\x${character.charCodeAt(0).toString(16).padStart(2, "0")}`;
}

/**
 * A caller-supplied front-matter scalar, always double-quoted so a value that holds
 * a colon, a comment marker or a leading indicator character is read as a string
 * rather than as structure, and escaped so a quote, a backslash or a control
 * character cannot end the line or start an escape of its own. `title`, `source`
 * and `area` are caller text and go through this. `date` is generated and
 * `severity` is one of a closed set, so neither can carry one.
 * @param {string} value
 * @returns {string}
 */
function quoteScalar(value) {
  return `"${value.replace(/["\\\u0000-\u001f\u007f]/g, escapeCharacter)}"`;
}

/**
 * Read back a value this renderer wrote: strip the quotes, then reverse each escape
 * {@link quoteScalar} emits. A bare value, or one whose quotes do not enclose it, is
 * read the shared way, because it was not written here.
 * @param {string} value
 * @returns {string}
 */
function unquoteOwnScalar(value) {
  const trimmed = value.trim();
  if (trimmed.length < 2 || !trimmed.startsWith('"') || !trimmed.endsWith('"')) return unquoteScalar(value);
  return trimmed
    .slice(1, -1)
    .replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|[\s\S])/g, (match, escape) =>
      escape.length === 1
        ? (ESCAPE_CHARACTERS.get(escape) ?? match)
        : String.fromCodePoint(Number.parseInt(escape.slice(1), 16)),
    );
}

/**
 * Render one item: the five keys in order, a blank line, then the body verbatim.
 * @param {FeedbackItem} item
 * @returns {string}
 */
export function renderItem(item) {
  return [
    "---",
    `title: ${quoteScalar(item.title)}`,
    `date: ${item.date}`,
    `source: ${quoteScalar(item.source)}`,
    `area: ${quoteScalar(item.area)}`,
    `severity: ${item.severity}`,
    "---",
    "",
    item.message.replace(/\s+$/, ""),
    "",
  ].join("\n");
}

/**
 * The first sentence of the message, ignoring leading headings and blank lines, so
 * a body that opens with `## What happened` still gets a readable default title.
 * @param {string} message
 * @returns {string}
 */
export function defaultTitle(message) {
  const prose = message
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .join(" ");
  const sentence = prose.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? prose;
  return sentence.trim() === "" ? "untitled finding" : sentence.trim();
}

/**
 * The slug a title, area and date become in a file name.
 * @param {string} text
 * @returns {string}
 */
function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/**
 * The front-matter fields of an item file, read back the way this renderer writes
 * them — quoting and escapes reversed — so a recurrence is recognised by the title
 * and area that were filed, not by their escaped form.
 * @param {string} text
 * @returns {Record<string, string>}
 */
function readFrontMatter(text) {
  if (!text.startsWith("---\n")) return {};
  const end = text.indexOf("\n---", 4);
  if (end === -1) return {};
  /** @type {Record<string, string>} */
  const fields = {};
  for (const line of text.slice(4, end).split("\n")) {
    const at = line.indexOf(":");
    if (at === -1) continue;
    fields[line.slice(0, at).trim()] = unquoteOwnScalar(line.slice(at + 1));
  }
  return fields;
}

/**
 * Insert one dated line at the end of `## Evidence`, so the recurrence reads with
 * the evidence already there and `## Proposed change` keeps its place.
 * @param {string} text
 * @param {string} line
 * @returns {string}
 */
function appendEvidenceLine(text, line) {
  const marker = "\n## Evidence\n";
  const start = text.indexOf(marker);
  if (start === -1) {
    throw new FeedbackError(
      "The item already filed has no \"## Evidence\" section, so the recurrence cannot be recorded there. " +
        "Fix the item, then file again. Nothing was written.",
      { exitCode: 2 },
    );
  }
  const contentStart = start + marker.length;
  const nextHeading = text.slice(contentStart).search(/\n## /);
  const sectionEnd = nextHeading === -1 ? text.length : contentStart + nextHeading;
  const section = text.slice(contentStart, sectionEnd).replace(/^\n+/, "").replace(/\s+$/, "");
  const evidence = section === "" ? `\n${line}\n` : `\n${section}\n${line}\n`;
  return text.slice(0, contentStart) + evidence + text.slice(sectionEnd);
}

// ─── The writer ───────────────────────────────────────────────────────────────

/**
 * Make sure the destination is a directory, creating it when it is absent. A path
 * that exists as a file, or that cannot be created, refuses the run.
 * @param {string} dir
 * @returns {Promise<void>}
 */
async function prepareDirectory(dir) {
  const info = await stat(dir).catch((err) => {
    if (/** @type {NodeJS.ErrnoException} */ (err).code === "ENOENT") return undefined;
    throw new FeedbackError(`Cannot use ${dir}: ${/** @type {Error} */ (err).message}. Nothing was written.`);
  });
  if (info === undefined) {
    await mkdir(dir, { recursive: true }).catch((err) => {
      throw new FeedbackError(
        `Cannot create ${dir}: ${/** @type {Error} */ (err).message}. Nothing was written.`,
      );
    });
    return;
  }
  if (!info.isDirectory()) {
    throw new FeedbackError(`Cannot file into ${dir}: it is a file, not a directory. Nothing was written.`);
  }
}

/**
 * Write one item, or record the recurrence of one already there.
 *
 * A filing matches an existing item on both `area` and `title`: a match appends one
 * dated evidence line and creates no second file. Otherwise the file is named
 * `<date>-<area>-<title>.md`, with a numeric suffix when a different title slugs to
 * a name that is taken.
 *
 * `newItem` is for the caller whose body is not a finding: a recurrence is recorded
 * in `## Evidence`, so a body with no such section can never be one. That caller
 * files a fresh item even where the title and area are already there, and the
 * numeric suffix keeps the two files apart.
 *
 * `fetch` is the module's only network seam. This function never calls it: it is
 * accepted here so a later adapter has to take the caller's network function
 * instead of reaching for the global, and the test files an item with it replaced
 * by a thrower in a process where no network module resolves.
 * @param {FeedbackItem} item
 * @param {FeedbackDestination} destination
 * @param {{ fetch?: typeof fetch, newItem?: boolean }} [options]
 * @returns {Promise<{ path: string, created: boolean }>} The file touched and whether it was new
 */
export async function fileFeedback(item, destination, { fetch = globalThis.fetch, newItem = false } = {}) {
  void fetch;

  const dir = resolve(destination.path);
  await prepareDirectory(dir);
  const names = (await readdir(dir)).filter((name) => name.endsWith(".md")).sort();

  if (!newItem) {
    for (const name of names) {
      const path = join(dir, name);
      const text = await readFile(path, "utf8").catch(() => undefined);
      if (text === undefined) continue;
      const fields = readFrontMatter(text);
      if (fields.title !== item.title || fields.area !== item.area) continue;

      const updated = appendEvidenceLine(text, `- ${item.date} — filed again (source: ${item.source}).`);
      await writeItem(path, updated);
      return { path, created: false };
    }
  }

  const slug = slugify(`${item.date.slice(0, 10)}-${item.area}-${item.title}`);
  let name = `${slug}.md`;
  for (let suffix = 2; names.includes(name); suffix += 1) {
    name = `${slug}-${suffix}.md`;
  }
  const path = join(dir, name);
  await writeItem(path, renderItem(item));
  return { path, created: true };
}

/**
 * Write one file, naming the path and the reason when it cannot be written.
 * @param {string} path
 * @param {string} text
 * @returns {Promise<void>}
 */
async function writeItem(path, text) {
  await writeFile(path, text, "utf8").catch((err) => {
    throw new FeedbackError(`Cannot write ${path}: ${/** @type {Error} */ (err).message}. Nothing was written.`);
  });
}

// ─── The command ──────────────────────────────────────────────────────────────

/**
 * Read everything a piped stdin carries. A terminal has no message, so it is not
 * read — the command prints usage instead.
 * @param {NodeJS.ReadStream} stdin
 * @returns {Promise<string>}
 */
async function readStdin(stdin) {
  if (stdin.isTTY === true) return "";
  let text = "";
  for await (const chunk of stdin) {
    text += String(chunk);
  }
  return text;
}

/**
 * The usage text a run with no message prints.
 * @param {string} programName
 * @returns {string}
 */
function usageText(programName) {
  return (
    `Usage: ${programName} feedback "<message>" [options]\n` +
    "\n" +
    'The message is the item\'s body: it carries the "## What happened", "## Evidence" and\n' +
    '"## Proposed change" sections. Pipe a long message on stdin instead of quoting it.\n' +
    "\n" +
    "Options:\n" +
    "  --area <name>               The component the finding is about (default: general)\n" +
    "  --severity <low|medium|high>\n" +
    "                              How much harm the behaviour does (default: low)\n" +
    "  --source <text>             Who or what filed it (default: cli)\n" +
    "  --title <text>              The finding in one phrase (default: first sentence)\n" +
    "  --dir <path>                File into this directory for this run only\n" +
    "  --dry-run                   Print the rendered item and write nothing\n"
  );
}

/**
 * Run `ctx feedback`. The command prints the path it wrote, and the setting that
 * chose the destination, so the caller can report both.
 * @param {import("../../lib/cli.mjs").ParsedArgs} parsed
 * @param {string} programName
 * @param {{ env?: Record<string, string | undefined>, homeDir?: string, stdin?: NodeJS.ReadStream,
 *   stdout?: NodeJS.WritableStream, stderr?: NodeJS.WritableStream }} [io]
 * @returns {Promise<number>} The exit code
 */
export async function runFeedbackCommand(parsed, programName, io = {}) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  if (parsed.optionError) {
    stderr.write(`${parsed.optionError}\n`);
    return 1;
  }

  try {
    const typed = (parsed.feedbackMessage ?? "").trim();
    const message = typed === "" ? (await readStdin(io.stdin ?? process.stdin)).trim() : typed;
    if (message === "") {
      stderr.write(usageText(programName));
      return 1;
    }

    const env = io.env ?? process.env;
    const homeDir = io.homeDir ?? homedir();
    const destination =
      parsed.dir !== undefined
        ? directoryDestination(parsed.dir, homeDir)
        : await resolveDestination(env, homeDir);

    /** @type {FeedbackItem} */
    const item = {
      title: parsed.title ?? defaultTitle(message),
      date: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
      source: parsed.source ?? "cli",
      area: parsed.area ?? "general",
      severity: /** @type {"low" | "medium" | "high"} */ (parsed.severity ?? SEVERITIES[0]),
      message,
    };

    if (parsed.dryRun === true) {
      stdout.write(renderItem(item));
      return 0;
    }

    const result = await fileFeedback(item, destination);
    stdout.write(
      `✓ Filed feedback → ${result.path}\n` +
        `  dest · ${destination.source}\n` +
        `  mode · ${result.created ? "new item" : "appended to the existing item"}\n`,
    );
    return 0;
  } catch (err) {
    const error = /** @type {Error} */ (err);
    stderr.write(`${error.message}\n`);
    return error instanceof FeedbackError ? error.exitCode : 1;
  }
}
