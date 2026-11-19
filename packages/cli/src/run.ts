import { ToolError } from '@tooly/core';
import type { Deps, ModeDef, Registry, ToolDef } from '@tooly/tools';
import { parseArgs } from 'node:util';
import pkg from '../package.json' with { type: 'json' };
import { UsageError, describeFields, parseModeArgs } from './args.ts';
import { listJson, listText, modeHelp, webOnlyNote, toolHelp, usageText } from './help.ts';
import { buildInput, validate } from './input.ts';
import { MAX_INPUT_BYTES, type CliIo } from './io.ts';
import { emit, toJson } from './output.ts';

export interface CliContext {
  registry: Registry;
  deps: Deps;
  io: CliIo;
  /** Overridable so tests need no 64 MiB fixtures. */
  maxInputBytes?: number;
}

const EXIT_OK = 0;
const EXIT_INTERNAL = 1;
const EXIT_USAGE = 2;
const EXIT_TOOL_ERROR = 3;

function isHelp(arg: string | undefined): boolean {
  return arg === '--help' || arg === '-h';
}

function list(args: string[], { registry, io }: CliContext): number {
  let json: boolean;
  try {
    json = parseArgs({ args, options: { json: { type: 'boolean' } }, allowPositionals: false }).values.json === true;
  } catch (error) {
    throw new UsageError(
      'usage',
      error instanceof Error ? (error.message.split('\n')[0] ?? 'invalid arguments') : 'invalid arguments',
    );
  }
  io.stdout(json ? toJson(listJson(registry)) : `${listText(registry)}\n`);
  return EXIT_OK;
}

interface Target {
  tool: ToolDef;
  mode: ModeDef;
  aliasParams: Record<string, string>;
  alias?: { slug: string; mode: string; params: Record<string, string> };
  rest: string[];
}

/** Returns a target, or the exit code when the command was fully handled (help, missing mode). */
function resolveTarget(argv: string[], { registry, io }: CliContext): Target | number {
  const first = argv[0] as string;
  const tool = registry.getTool(first);
  if (tool) {
    const second = argv[1];
    if (second === undefined || isHelp(second)) {
      if (second === undefined) {
        throw new UsageError(
          'missing-mode',
          `"${tool.slug}" needs a mode: ${tool.modes.map((m) => `${m.id}${webOnlyNote(m)}`).join(', ')}`,
        );
      }
      io.stdout(`${toolHelp(tool)}\n`);
      return EXIT_OK;
    }
    const found = registry.getMode(tool.slug, second);
    if (!found) {
      throw new UsageError(
        'unknown-mode',
        `"${tool.slug}" has no mode "${second}"; modes: ${tool.modes.map((m) => `${m.id}${webOnlyNote(m)}`).join(', ')}`,
      );
    }
    return { tool, mode: found.mode, aliasParams: {}, rest: argv.slice(2) };
  }
  const alias = registry.resolveAlias(first);
  if (alias) {
    return {
      tool: alias.tool,
      mode: alias.mode,
      aliasParams: alias.params,
      alias: { slug: first, mode: alias.mode.id, params: alias.params },
      rest: argv.slice(1),
    };
  }
  throw new UsageError('unknown-tool', `unknown tool "${first}". Run "tooly list" to see the available tools.`);
}

async function execute(argv: string[], ctx: CliContext, state: { debug: boolean }): Promise<number> {
  const { io, deps } = ctx;
  const first = argv[0];
  if (first === undefined || first === 'help' || isHelp(first)) {
    io.stdout(`${usageText(pkg.version)}\n`);
    return EXIT_OK;
  }
  if (first === '--version' || first === '-v') {
    io.stdout(`${pkg.version}\n`);
    return EXIT_OK;
  }
  if (first === 'list') return list(argv.slice(1), ctx);

  const target = resolveTarget(argv, ctx);
  if (typeof target === 'number') return target;
  const { tool, mode, rest } = target;

  const fields = describeFields(mode);
  const flags = parseModeArgs(rest, fields);
  state.debug = flags.debug;
  if (flags.help) {
    io.stdout(
      `${modeHelp(tool, mode, target.alias ? { slug: target.alias.slug, mode: mode.id, params: target.aliasParams } : undefined)}\n`,
    );
    return EXIT_OK;
  }
  // After the help check, so the mode can still be looked up; before any input is read, so stdin is never consumed.
  if (mode.api === false) throw new UsageError('browser-only', 'This mode only works in the web app.');

  const raw = await buildInput(mode, fields, flags, target.aliasParams, {
    io,
    maxInputBytes: ctx.maxInputBytes ?? MAX_INPUT_BYTES,
  });
  const input = validate(mode, fields, raw);
  // No timeout here: the user owns the process and can interrupt it.
  const output = await mode.run(input, deps);
  await emit(mode, output, { io, out: flags.out, jsonOutput: flags.jsonOutput });
  return EXIT_OK;
}

/** Pure with respect to the process: all I/O goes through `ctx.io`, and the exit code is returned, not applied. */
export async function runCli(argv: string[], ctx: CliContext): Promise<number> {
  // Whether --debug was really given as a flag is only known once the mode's flags are parsed.
  const state = { debug: false };
  try {
    return await execute(argv, ctx, state);
  } catch (error) {
    if (error instanceof UsageError) {
      ctx.io.stderr([`error [${error.code}]: ${error.message}`, ...error.lines].join('\n') + '\n');
      return EXIT_USAGE;
    }
    if (error instanceof ToolError) {
      ctx.io.stderr(`error [${error.code}]: ${error.message}\n`);
      return EXIT_TOOL_ERROR;
    }
    const message = error instanceof Error ? error.message : String(error);
    const stack = state.debug && error instanceof Error && error.stack ? `${error.stack}\n` : '';
    ctx.io.stderr(`error [internal]: ${message}\n${stack}`);
    return EXIT_INTERNAL;
  }
}
