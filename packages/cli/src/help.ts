import type { Alias, ModeDef, Registry, ToolDef } from '@tooly/tools';
import { describeFields, type FieldSpec } from './args.ts';

/** One wording for a mode the CLI cannot run, so a reader meets the same note in every listing and help text. */
const WEB_ONLY_NOTE = 'web app only';

/** The note after a mode's name in every listing; a mode the CLI can run carries none. */
export function webOnlyNote(mode: ModeDef): string {
  return mode.api === false ? ` (${WEB_ONLY_NOTE})` : '';
}

const SECRET_WARNING = 'Prefer @file or - for this value: command-line arguments are visible to other users.';

export function usageText(version: string): string {
  return `tooly ${version}: developer utilities on the command line

Usage:
  tooly list [--json]                         List tools and their modes
  tooly <tool> <mode> [flags]                 Run a tool mode
  tooly <alias> [flags]                       Run a legacy alias (it supplies its mode and defaults)
  tooly <tool> --help                         List a tool's modes
  tooly <tool> <mode> --help                  Show the flags of a mode
  tooly --version

${commonFlagsText()}`;
}

function commonFlagsText(): string {
  return `Output: a result with a single text value prints it raw; a single list of strings prints one item per line;
anything else prints as JSON. Binary output needs --out unless stdout is redirected.

Common flags:
  --json <object>     Whole input as a JSON object (bytes as Base64); explicit --<field> flags override its keys
  --out <path>        Write the result to a file instead of stdout (needed for binary output on a terminal)
  --json-output       Always print the result as JSON (bytes as Base64, bigint as decimal strings)
  --debug             Include a stack trace when an unexpected error occurs
  --help              Show help

Values:
  --<field> -         Read the value from stdin (one field per command)
  --<field> @path     Read the value from a file (raw bytes for binary fields, UTF-8 text otherwise)
  --<field> @@text    The literal text "@text"; use --<field> '' for an empty value
  Arrays take comma-separated values or a repeated flag; objects take a JSON string.
  Binary fields accept only - and @path.
  A value starting with a dash works as --<field> -5 or --<field>=-5; use --<field>=<value> when it looks like a
  flag of this command. A lone -- ends the flags.

Exit codes: 0 ok, 2 usage or validation error, 3 tool error, 1 anything else.`;
}

function typeText(field: FieldSpec): string {
  switch (field.kind) {
    case 'boolean':
      return '[true|false]';
    case 'bytes':
      return '<file>';
    case 'object':
      return '<json>';
    case 'array':
      return field.allowed ? `<${field.allowed.join(',')}>` : '<value,...>';
    case 'number':
      return '<number>';
    default:
      return field.allowed ? `<${field.allowed.join('|')}>` : field.kind === 'string' ? '<string>' : '<value>';
  }
}

function fieldLine(field: FieldSpec): string {
  const notes: string[] = [];
  switch (field.kind) {
    case 'boolean':
      notes.push('boolean; --no-' + field.name + ' sets false');
      break;
    case 'number':
      notes.push('number');
      break;
    case 'array':
      notes.push('comma-separated list or repeated flag');
      break;
    case 'object':
      notes.push('JSON object as a string');
      break;
    case 'bytes':
      notes.push('binary file: @path or - (stdin)');
      break;
    default:
      if (!field.allowed) notes.push('text');
  }
  notes.push(field.required ? 'required' : 'optional');
  if (field.default !== undefined) notes.push(`default: ${JSON.stringify(field.default)}`);
  if (field.description) notes.push(field.description);
  return `  --${field.name} ${typeText(field)}  ${notes.join('; ')}`;
}

export function modeHelp(tool: ToolDef, mode: ModeDef, alias?: Alias): string {
  const fields = describeFields(mode);
  const name = alias ? alias.slug : `${tool.slug} ${mode.id}`;
  const lines = [`tooly ${name}: ${mode.title}${webOnlyNote(mode)}`, tool.description, ''];
  if (alias) {
    const params = Object.entries(alias.params ?? {})
      .map(([key, value]) => `${key}=${value}`)
      .join(' ');
    lines.push(`Alias for "tooly ${tool.slug} ${mode.id}"${params ? ` with defaults ${params}` : ''}.`, '');
  }
  lines.push(`Usage: tooly ${name} [--<field> <value>]... [--json '<object>'] [--out <path>] [--json-output]`, '');
  if (mode.api === false) {
    lines.push(`The CLI cannot run this mode (${WEB_ONLY_NOTE}); the help is shown for reference.`, '');
  }
  if (mode.runsOn === 'server') {
    lines.push('This mode makes network requests from your machine.', '');
  }
  lines.push('Fields:', ...(fields.length > 0 ? fields.map(fieldLine) : ['  (none)']), '');
  if (mode.secret === true || fields.some((f) => f.secret)) {
    lines.push(SECRET_WARNING, '');
  }
  lines.push(commonFlagsText());
  return lines.join('\n');
}

export function toolHelp(tool: ToolDef): string {
  const modes = tool.modes.map(
    (m) => `  ${m.id}  ${m.title}${m.runsOn === 'server' ? ' (server)' : ''}${webOnlyNote(m)}`,
  );
  const aliases = tool.aliases.map((a) => `  ${a.slug} -> ${a.mode}`);
  return [
    `tooly ${tool.slug}: ${tool.name}`,
    tool.description,
    '',
    `Usage: tooly ${tool.slug} <mode> [flags]`,
    '',
    'Modes:',
    ...modes,
    ...(aliases.length > 0 ? ['', 'Aliases:', ...aliases] : []),
    '',
    `Run "tooly ${tool.slug} <mode> --help" for the flags of a mode.`,
  ].join('\n');
}

export function listText(registry: Registry): string {
  return registry.tools
    .flatMap((tool) => [
      `${tool.slug}  ${tool.name} — ${tool.description}`,
      ...tool.modes.map((m) => `  ${m.id}  ${m.title}${m.runsOn === 'server' ? ' (server)' : ''}${webOnlyNote(m)}`),
    ])
    .join('\n');
}

export function listJson(registry: Registry): unknown {
  return registry.tools.map((tool) => ({
    slug: tool.slug,
    name: tool.name,
    description: tool.description,
    category: tool.category,
    aliases: tool.aliases.map((a) => a.slug),
    modes: tool.modes.map((m) => ({
      id: m.id,
      title: m.title,
      runsOn: m.runsOn,
      api: m.api !== false,
      secret: m.secret === true,
    })),
  }));
}
