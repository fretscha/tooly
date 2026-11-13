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
  const reportedArgs = new Set<string>();
  const stages = new Set<string>();
  let stageCount = 0;

  // A `# syntax=` parser directive names a frontend image that BuildKit pulls before anything else is built.
  for (const [index, raw] of dockerfile.split('\n').entries()) {
    const trimmed = raw.trim();
    if (trimmed === '') continue;
    if (!trimmed.startsWith('#')) break;
    const directive = /^#\s*syntax\s*=\s*(\S+)/i.exec(trimmed);
    if (directive?.[1] !== undefined && !DIGEST.test(directive[1])) {
      found.push({
        line: index + 1,
        reference: directive[1],
        problem: 'the syntax directive names a frontend image without an @sha256:<64 hex> digest.',
      });
    }
  }

  // An image named by COPY --from or RUN --mount from= is as much a build input as a FROM.
  const checkSource = (line: number, written: string, flag: string): void => {
    const variable = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/.exec(written);
    const resolved = variable?.[1] === undefined ? written : (argDefaults.get(variable[1]) ?? '');
    const isStage = stages.has(resolved) || (/^\d+$/.test(resolved) && Number(resolved) < stageCount);
    if (isStage || DIGEST.test(resolved)) return;
    found.push({
      line,
      reference: resolved === '' ? written : resolved,
      problem: `${flag}${written} is neither a stage of this Dockerfile nor an image with an @sha256:<64 hex> digest.`,
    });
  };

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
          reportedArgs.add(name);
          found.push({ line, reference: value, problem: `ARG ${name} default has no @sha256:<64 hex> digest.` });
        }
      }
      continue;
    }

    const copy = /^COPY\s+(?:--\S+\s+)*?--from=(\S+)/i.exec(text);
    if (copy?.[1] !== undefined) checkSource(line, copy[1], '--from=');
    if (/^RUN\s/i.test(text)) {
      for (const mount of text.matchAll(/--mount=\S*?\bfrom=([^,\s]+)/g)) {
        if (mount[1] !== undefined) checkSource(line, mount[1], '--mount from=');
      }
    }

    const from = /^FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(text);
    if (from?.[1] === undefined) continue;
    const written = from[1];
    const variable = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/.exec(written);
    const resolved = variable?.[1] === undefined ? written : (argDefaults.get(variable[1]) ?? '');
    const exempt = resolved.toLowerCase() === 'scratch' || stages.has(resolved);
    // The ARG default was already reported at its own line; one finding per cause.
    const alreadyReported = variable?.[1] !== undefined && reportedArgs.has(variable[1]);
    if (!exempt && !alreadyReported && !DIGEST.test(resolved)) {
      found.push({
        line,
        reference: resolved === '' ? written : resolved,
        problem:
          resolved === ''
            ? `FROM ${written} has no default to resolve, so it cannot be shown to be pinned.`
            : `FROM ${written} resolves to an image without an @sha256:<64 hex> digest.`,
      });
    }
    stageCount += 1;
    if (from[2] !== undefined) stages.add(from[2]);
  }
  return found;
}
