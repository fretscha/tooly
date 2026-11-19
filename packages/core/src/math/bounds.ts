// Size limits for the math evaluator, the second line behind the allowlist in math.ts. The allowlist keeps every value
// a double, a complex number, a unit, a boolean or a matrix of those, but a short expression can still ask for
// gigabytes of them (`1:1e8`, `ones(1e4, 1) * ones(1, 1e4)`). Every allowed function is wrapped: `checkArguments`
// refuses a call whose output is too large by its arguments before mathjs allocates anything, and `chargeResult`
// weighs what a call returned, refuses a matrix above the cap and charges the rest to the budget of the whole
// evaluation, which stops recursion that never builds any single large value.
//
// Nothing here imports mathjs itself: math.ts loads it only when the first expression is evaluated and hands its type
// tests over with `useTypeTests`.
import type { MathJsInstance } from 'mathjs';

export const MAX_MATH_ELEMENTS = 10_000;
/** Longest result text. */
export const MAX_TEXT_LENGTH = 10_000;
/** Digits of the largest combinatorial result whose loop mathjs may run (it multiplies one factor at a time). */
const MAX_DIGITS = 10_000;
/**
 * Words of eight bytes that one evaluation may produce in total, garbage included, by the weights in `weigh`
 * (calibrated from heap measurements of matrices of each type).
 */
export const EVALUATION_BUDGET = 10_000_000;

type TypeTests = Pick<MathJsInstance, 'isComplex' | 'isIndex' | 'isMatrix' | 'isResultSet' | 'isUnit'>;

let typeTests: TypeTests | undefined;

export function useTypeTests(math: TypeTests): void {
  typeTests = math;
}

function tests(): TypeTests {
  if (!typeTests) throw new Error('The math bounds were used before mathjs was loaded.');
  return typeTests;
}

const isComplex: TypeTests['isComplex'] = (x) => tests().isComplex(x);
const isIndex: TypeTests['isIndex'] = (x) => tests().isIndex(x);
const isMatrix: TypeTests['isMatrix'] = (x) => tests().isMatrix(x);
const isResultSet: TypeTests['isResultSet'] = (x) => tests().isResultSet(x);
const isUnit: TypeTests['isUnit'] = (x) => tests().isUnit(x);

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
  remaining: number;
  refusal: Refusal | undefined;
  /** An error of this module's own code (a bug), kept apart from what mathjs throws for the expression. */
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
  const evaluation: Evaluation = { remaining: EVALUATION_BUDGET, refusal: undefined, internal: undefined };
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
 * Runs a guard. A refusal passes through; any other error is a bug of the guard, recorded so that the caller reports
 * it as such instead of as a fault of the expression. A stack overflow can strike in any frame, so it stays a fault of
 * the (too deeply recursive) expression.
 */
export function guard<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (!(error instanceof Refusal) && !isStackOverflow(error) && current) current.internal ??= error;
    throw error;
  }
}

// NaN passes: it comes from an argument mathjs itself refuses.
function capElements(count: number): void {
  if (count > MAX_MATH_ELEMENTS) refuse('too-large');
}

function capDigits(digits: number): void {
  if (digits > MAX_DIGITS) refuse('too-large');
}

// ---------------------------------------------------------------------------------------------------------------
// Weighing results

/** Number of leaves in a (possibly nested) plain array; a matrix inside counts once and is weighed on its own. */
function countLeaves(array: readonly unknown[]): number {
  let count = 0;
  for (const item of array) count += Array.isArray(item) ? countLeaves(item) : 1;
  return count;
}

/**
 * Weight of a value in words. Only the value types the allowlist can produce are known; anything else means a value
 * slipped past the allowlist and is refused.
 */
function weigh(value: unknown, seen: Set<object>): number {
  switch (typeof value) {
    case 'number':
    case 'boolean':
    case 'undefined':
      return 1;
    case 'function':
      return 8;
    case 'object':
      break;
    default:
      refuse('function-disabled');
  }
  if (value === null) return 1;
  if (seen.has(value)) return 0;
  seen.add(value);
  if (isComplex(value)) return 12;
  // A unit carries its own list of unit and prefix records: about 600 bytes measured.
  if (isUnit(value)) return 80 + weigh(value.value, seen);
  if (isMatrix(value)) {
    capElements(value.size().reduce((a, b) => a * b, 1));
    // A dense matrix hands out its own data; a sparse one a dense copy, which the cap above keeps small.
    return 8 + weigh(value.valueOf(), seen);
  }
  if (Array.isArray(value)) {
    capElements(countLeaves(value));
    let weight = 2;
    for (const item of value) weight += weigh(item, seen);
    return weight;
  }
  if (isResultSet(value)) return weigh(value.entries, seen);
  if (isIndex(value)) {
    checkIndex(value as unknown as IndexLike);
    return 8;
  }
  return refuse('function-disabled');
}

/**
 * An index is built for every read such as `A[2, 3]`. A read of a matrix within the cap never needs an index past
 * it, so a larger one is refused before mathjs builds its ranges.
 */
interface IndexLike {
  isObjectProperty(): boolean;
  max(): unknown[];
}

function checkIndex(index: IndexLike): void {
  if (index.isObjectProperty()) refuse('function-disabled');
  capElements(index.max().reduce<number>((total, max) => total * (toNumber(max) + 1 || 1), 1));
}

/** Refuses a value above the caps and charges its weight to the evaluation's budget. */
export function chargeResult(value: unknown): void {
  const weight = weigh(value, new Set());
  if (!current) return;
  current.remaining -= weight;
  if (current.remaining < 0) refuse('too-large');
}

/** Applies the caps to the final value without charging it again. */
export function checkFinal(value: unknown): void {
  weigh(value, new Set());
}

// ---------------------------------------------------------------------------------------------------------------
// Checking arguments before a call

function toNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (isUnit(value)) return toNumber(value.value);
  return Number.NaN;
}

function isCollection(value: unknown): boolean {
  return Array.isArray(value) || isMatrix(value);
}

function shapeOf(value: unknown): number[] {
  if (isMatrix(value)) return value.size();
  if (Array.isArray(value)) {
    const shape: number[] = [];
    let level: unknown = value;
    while (Array.isArray(level)) {
      shape.push(level.length);
      level = level[0];
    }
    return shape;
  }
  return [];
}

const count = (value: unknown): number => shapeOf(value).reduce((a, b) => a * b, 1);

function numericLeaves(value: unknown, into: number[] = []): number[] {
  if (isMatrix(value)) numericLeaves(value.valueOf(), into);
  else if (Array.isArray(value)) for (const item of value) numericLeaves(item, into);
  else if (typeof value !== 'string' && value !== undefined) into.push(toNumber(value));
  return into;
}

/** The product of all numbers among the arguments: the element count of `ones(2, 3)` and of `ones([2, 3])`. */
function productOfSizes(args: readonly unknown[]): number {
  return args.flatMap((arg) => numericLeaves(arg)).reduce((a, b) => a * (Number.isNaN(b) ? 1 : Math.abs(b)), 1);
}

/** Elements of an element-wise call: mathjs broadcasts `[n x 1] + [1 x m]` to `n x m`. */
function broadcastCount(shapes: number[][]): number {
  const rank = Math.max(...shapes.map((shape) => shape.length));
  let total = 1;
  for (let axis = 1; axis <= rank; axis++) {
    total *= Math.max(...shapes.map((shape) => shape[shape.length - axis] ?? 1));
  }
  return total;
}

/** The shape of each partial product, so `ones(1, 1e4) * ones(1e4, 1)` passes and an outer product does not. */
function checkProductShapes(args: readonly unknown[]): void {
  let shape: number[] = [];
  for (const arg of args) {
    const next = shapeOf(arg);
    if (shape.length === 0) shape = next;
    else if (next.length === 2 && shape.length === 2) shape = [shape[0] ?? 1, next[1] ?? 1];
    else if (next.length === 2 && shape.length === 1) shape = [next[1] ?? 1];
    else if (next.length === 1 && shape.length === 2) shape = [shape[0] ?? 1];
    else if (next.length === 1 && shape.length === 1) shape = [];
    capElements(shape.reduce((a, b) => a * b, 1));
  }
}

/** range(start, end), range(start, end, step) and range(start, end, includeEnd); the syntax `a:b:c` calls it too. */
function rangeCount(args: readonly unknown[]): number {
  const step = typeof args[2] === 'boolean' || args[2] === undefined ? 1 : args[2];
  const span = toNumber(args[1]) - toNumber(args[0]);
  const stride = toNumber(step);
  if (Number.isNaN(span) || Number.isNaN(stride) || stride === 0 || span * stride < 0) return 0;
  return Math.floor(span / stride) + 1;
}

/** An upper bound of the digits of n choose k: at most min(k, n - k) factors of at most n each. */
const choiceDigits = (n: number, k: number): number => Math.min(k, n - k) * Math.log10(Math.max(n, 2));

/** log10 of x!, by Stirling's formula. */
function factorialDigits(x: number): number {
  if (!(x > 1)) return 1;
  return (x + 0.5) * Math.log10(x) - x * Math.LOG10E + 0.4;
}

/**
 * Checks for the allowed functions whose output can be far larger than their input, or whose loop runs as long as a
 * number says. Functions whose output is at most about as large as their input need no entry: the weighing of
 * results catches them right after the call.
 */
const CHECKS: Record<string, (args: unknown[]) => void> = {
  ones: (args) => {
    capElements(productOfSizes(args));
  },
  zeros: (args) => {
    capElements(productOfSizes(args));
  },
  identity: (args) => {
    const sizes = args.flatMap((arg) => numericLeaves(arg));
    capElements(sizes.length === 1 ? (sizes[0] ?? 0) ** 2 : productOfSizes(args));
  },
  range: (args) => {
    capElements(rangeCount(args));
  },
  resize: (args) => {
    capElements(productOfSizes([args[1]]));
  },
  diag: (args) => {
    const shape = shapeOf(args[0]);
    if (shape.length <= 1) capElements(((shape[0] ?? 1) + Math.abs(toNumber(args[1] ?? 0) || 0)) ** 2);
  },
  kron: (args) => {
    capElements(count(args[0]) * count(args[1]));
  },
  multiply: (args) => {
    checkProductShapes(args);
  },
  combinations: (args) => {
    capDigits(choiceDigits(toNumber(args[0]), toNumber(args[1])));
  },
  combinationsWithRep: (args) => {
    capDigits(choiceDigits(toNumber(args[0]) + toNumber(args[1]) - 1, toNumber(args[1])));
  },
  permutations: (args) => {
    capDigits(
      args.length > 1
        ? toNumber(args[1]) * Math.log10(Math.max(toNumber(args[0]), 2))
        : factorialDigits(toNumber(args[0])),
    );
  },
  multinomial: (args) => {
    capDigits(factorialDigits(numericLeaves(args[0]).reduce((a, b) => a + b, 0)));
  },
};

/** Functions whose matrix arguments are not combined element by element; the checks above or the result cover them. */
const NOT_ELEMENTWISE = new Set(['multiply', 'kron', 'concat', 'deepEqual', 'matrixFromRows', 'matrixFromColumns']);

/** Refuses a call before it runs: a function argument (no callbacks), or an output too large by the arguments. */
export function checkArguments(name: string, args: readonly unknown[]): void {
  if (args.some((arg) => typeof arg === 'function')) refuse('function-disabled');
  if (!NOT_ELEMENTWISE.has(name)) checkEvaluatedOperands(args);
  if (Object.hasOwn(CHECKS, name)) CHECKS[name]?.([...args]);
}

/** The element-wise check alone, for the short-circuit operators, whose operands arrive unevaluated. */
export function checkEvaluatedOperands(values: readonly unknown[]): void {
  const shapes = values.filter(isCollection).map(shapeOf);
  if (shapes.length >= 2) capElements(broadcastCount(shapes));
}
