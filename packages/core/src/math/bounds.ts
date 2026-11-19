// The evaluation state of the math evaluator: refusals, the call budget, and the line between faults of the
// expression and bugs of the evaluator. The sizes of values are bounded in math.ts (scalars only, units capped).

/** Longest result text. Several statements, each a long unit, can still write more. */
export const MAX_TEXT_LENGTH = 10_000;
/**
 * Calls of allowed functions (operators included) one evaluation may make. Each call's result is a capped scalar, so
 * this bounds the garbage an evaluation makes, and turns runaway recursion (`f(n) = f(n-1) + f(n-1)`) into a quick,
 * deterministic refusal on every surface.
 */
const MAX_CALLS = 10_000_000;

export type RefusalCode = 'too-large' | 'function-disabled';

export class Refusal extends Error {
  readonly code: RefusalCode;
  constructor(code: RefusalCode) {
    super(code);
    this.name = 'Refusal';
    this.code = code;
  }
}

interface Evaluation {
  calls: number;
  refusal: Refusal | undefined;
  /** An error of the evaluator's own code (a bug), kept apart from what mathjs throws for the expression. */
  internal: unknown;
}

let current: Evaluation | undefined;

export type Outcome<T> =
  | { kind: 'value'; value: T }
  | { kind: 'refused'; refusal: Refusal }
  | { kind: 'internal'; error: unknown }
  | { kind: 'failed' };

/** Runs one evaluation with a fresh budget; evaluations are synchronous, so one module-level slot is enough. */
export function withBudget<T>(run: () => T): Outcome<T> {
  const evaluation: Evaluation = { calls: 0, refusal: undefined, internal: undefined };
  current = evaluation;
  try {
    const value = run();
    // mathjs could catch an error of ours and carry on; the first one still decides the outcome.
    if (evaluation.internal !== undefined) return { kind: 'internal', error: evaluation.internal };
    return evaluation.refusal ? { kind: 'refused', refusal: evaluation.refusal } : { kind: 'value', value };
  } catch (error) {
    if (evaluation.internal !== undefined) return { kind: 'internal', error: evaluation.internal };
    const refusal = evaluation.refusal ?? (error instanceof Refusal ? error : undefined);
    return refusal ? { kind: 'refused', refusal } : { kind: 'failed' };
  } finally {
    current = undefined;
  }
}

export function refuse(code: RefusalCode): never {
  const refusal = new Refusal(code);
  if (current) current.refusal ??= refusal;
  throw refusal;
}

const isStackOverflow = (error: unknown): boolean =>
  error instanceof RangeError && error.message.includes('call stack');

/**
 * Runs evaluator code. A refusal passes through; any other error is a bug of the evaluator, recorded so that the
 * caller reports it as such instead of as a fault of the expression. A stack overflow can strike in any frame, so it
 * stays a fault of the (too deeply recursive) expression.
 */
export function guard<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (!(error instanceof Refusal) && !isStackOverflow(error) && current) current.internal ??= error;
    throw error;
  }
}

/** Counts one call of an allowed function against the budget. */
export function countCall(): void {
  if (current && ++current.calls > MAX_CALLS) refuse('too-large');
}
