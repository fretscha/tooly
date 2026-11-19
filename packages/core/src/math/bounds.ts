// The evaluation state of the math evaluator: refusals, the budgets of one evaluation (calls, unit factors, nesting),
// and the line between faults of the expression and bugs of the evaluator. The sizes of single values are bounded in
// math.ts (scalars only, units capped).

/** Longest result text. Several statements, each a long unit, can still write more. */
export const MAX_TEXT_LENGTH = 10_000;
/**
 * Calls of allowed functions (operators included) one evaluation may make. This bounds the garbage an evaluation
 * makes, and turns runaway recursion (`f(n) = f(n-1) + f(n-1)`) into a quick, deterministic refusal on every surface.
 */
const MAX_CALLS = 10_000_000;
/**
 * Unit factors the results of allowed calls may have, summed over one evaluation. A unit is the only value whose
 * size an expression controls (up to the cap in math.ts), so this bounds the bytes of all units an evaluation makes
 * through calls, alive or not, whatever its shape: a factor takes 61 bytes of V8 heap, so 100,000 are about 6 MB. A
 * calculation by hand makes about ten (`2 kg * 9.81 m/s^2 to N` is counted as 9).
 */
const MAX_FACTORS = 100_000;
/**
 * Levels of nesting that may be open at once: the levels of the expression itself plus those of every user function
 * call in progress (math.ts says what a level weighs). The stack an engine has differs between the browser, the
 * server and the CLI: without a cap the same recursion gave a result on one surface and a stack overflow on another.
 * The smallest stack measured, a module worker of Chrome on its first evaluation, overflows between 16,700 and
 * 63,000 levels for a recursion or a short-circuit operand, depending on its shape (the smallest for a short-circuit
 * over one deep operand, no recursion; Node's main thread, which the CLI uses, holds about twice as much). 4,000 is
 * 4.2 times below the smallest. It lets `f(n) = n > 0 ? f(n - 1) : 0` go 113 calls deep. A tree that is only deep
 * overflows sooner in these levels (835 negations at about 4,200); the 250-level tree cap in math.ts keeps it safe.
 *
 * The cap also bounds what is alive at a time. A value is a scalar, which refers to no other value, and a user
 * function is never a value (math.ts). So a value is held only by an open level (an operand or a parameter, each
 * weighing at least one), by a name of the scope or by a statement's result (at most 1,000 together, from the length
 * of the input), or for the length of one call by the allowed function that is working on it.
 */
const MAX_DEPTH = 4_000;

export type RefusalCode = 'too-large' | 'too-deep' | 'function-disabled';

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
  factors: number;
  depth: number;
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
  const evaluation: Evaluation = { calls: 0, factors: 0, depth: 0, refusal: undefined, internal: undefined };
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

/** Counts the factors of a unit that a call produced against the budget. */
export function countFactors(factors: number): void {
  if (current && (current.factors += factors) > MAX_FACTORS) refuse('too-large');
}

/** Opens levels of nesting, to be closed with `ascend` when the call that opened them returns. */
export function descend(levels: number): void {
  if (!current) return;
  if (current.depth + levels > MAX_DEPTH) refuse('too-deep');
  current.depth += levels;
}

export function ascend(levels: number): void {
  if (current) current.depth -= levels;
}
