// Pure core of `pnpm dockerfile:check`; scripts/check-dockerfile-pins.ts does the I/O. Erasable TypeScript.

export interface UnpinnedImage {
  line: number;
  reference: string;
  problem: string;
}

const DIGEST = /@sha256:[0-9a-f]{64}$/;

interface Instruction {
  line: number;
  text: string;
}

/** Joins backslash continuations and drops comments; `line` is where the instruction starts. */
function instructions(dockerfile: string): Instruction[] {
  const result: Instruction[] = [];
  let pending: Instruction | undefined;
  dockerfile.split('\n').forEach((raw, index) => {
    const trimmed = raw.trim();
    if (trimmed.startsWith('#')) return;
    const continues = trimmed.endsWith('\\');
    const content = continues ? trimmed.slice(0, -1).trim() : trimmed;
    if (pending) pending.text = `${pending.text} ${content}`.trim();
    else if (content !== '') pending = { line: index + 1, text: content };
    if (!continues && pending) {
      result.push(pending);
      pending = undefined;
    }
  });
  if (pending) result.push(pending);
  return result;
}

/**
 * A tag can be moved to different content after review; a digest cannot. Every base image (`FROM`) and every default of
 * an `ARG …_IMAGE` must carry one, so that a build cannot silently pick up an image nobody looked at.
 */
export function findUnpinnedImages(dockerfile: string): UnpinnedImage[] {
  const found: UnpinnedImage[] = [];
  const argDefaults = new Map<string, string | undefined>();
  const stages = new Set<string>();

  for (const { line, text } of instructions(dockerfile)) {
    const arg = /^ARG\s+([A-Za-z_][A-Za-z0-9_]*)(?:=(.*))?$/i.exec(text);
    if (arg?.[1] !== undefined) {
      const name = arg[1];
      const value = arg[2]?.trim().replace(/^(["'])(.*)\1$/, '$2');
      // A bare `ARG NAME` inside a stage re-exposes a global ARG; the global declaration is the one that is checked.
      const redeclaration = argDefaults.has(name) && value === undefined;
      if (!argDefaults.has(name)) argDefaults.set(name, value);
      if (name.endsWith('_IMAGE') && !redeclaration) {
        if (value === undefined || value === '') {
          found.push({ line, reference: name, problem: `ARG ${name} has no default, so the image is not pinned.` });
        } else if (!DIGEST.test(value)) {
          found.push({ line, reference: value, problem: `ARG ${name} default has no @sha256:<64 hex> digest.` });
        }
      }
      continue;
    }

    const from = /^FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(text);
    if (from?.[1] === undefined) continue;
    const written = from[1];
    const variable = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/.exec(written);
    const resolved = variable?.[1] === undefined ? written : (argDefaults.get(variable[1]) ?? '');
    const exempt = resolved.toLowerCase() === 'scratch' || stages.has(resolved);
    if (!exempt && !DIGEST.test(resolved)) {
      found.push({
        line,
        reference: resolved === '' ? written : resolved,
        problem:
          resolved === ''
            ? `FROM ${written} has no default to resolve, so it cannot be shown to be pinned.`
            : `FROM ${written} resolves to an image without an @sha256:<64 hex> digest.`,
      });
    }
    if (from[2] !== undefined) stages.add(from[2]);
  }
  return found;
}
