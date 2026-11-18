// Size limits for the math evaluator. mathjs builds whatever an expression asks for, and a short expression can ask
// for gigabytes (`1:1e8`, `ones(1e4, 1) * ones(1, 1e4)`, `bigint(2)^bigint(1e9)`). Every function an expression can
// reach is wrapped (math.ts): `checkArguments` refuses a call whose output can be computed from its arguments to be
// too large before mathjs allocates anything, and `chargeResult` weighs what a call returned, refuses anything above
// the per-value caps and charges the rest to the budget of the whole evaluation, which stops loops (map, recursion)
// that never build any single large value.
//
// Nothing here imports mathjs itself: math.ts loads it only when the first expression is evaluated and hands its type
// tests over with `useTypeTests`.
import type { MathJsInstance } from 'mathjs';

export const MAX_MATH_ELEMENTS = 10_000;
/** Longest text a value or the result may have. */
export const MAX_TEXT_LENGTH = 10_000;
/** Digits of the largest integer (bigint, fraction part, BigNumber exponent): the same order as the text limit. */
export const MAX_DIGITS = 10_000;
const MAX_BITS = Math.ceil(MAX_DIGITS * Math.log2(10));
/**
 * Words of eight bytes that one evaluation may produce in total, garbage included, by the weights in `weigh`
 * (calibrated from heap measurements of matrices of each type). It stops loops that never build any single large
 * value, and keeps the heap of the costliest accepted expression well below the worker's 256 MB.
 */
export const EVALUATION_BUDGET = 10_000_000;

type TypeTests = Pick<
  MathJsInstance,
  'isBigNumber' | 'isComplex' | 'isFraction' | 'isIndex' | 'isMatrix' | 'isResultSet' | 'isUnit'
>;

let typeTests: TypeTests | undefined;

export function useTypeTests(math: TypeTests): void {
  typeTests = math;
}

function tests(): TypeTests {
  if (!typeTests) throw new Error('The math bounds were used before mathjs was loaded.');
  return typeTests;
}

const isBigNumber: TypeTests['isBigNumber'] = (x) => tests().isBigNumber(x);
const isComplex: TypeTests['isComplex'] = (x) => tests().isComplex(x);
const isFraction: TypeTests['isFraction'] = (x) => tests().isFraction(x);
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
}

let current: Evaluation | undefined;

/** Runs one evaluation with a fresh budget; evaluations are synchronous, so one module-level slot is enough. */
export function withBudget<T>(run: () => T): { value: T; refusal: undefined } | { value: undefined; refusal: Refusal } {
  const evaluation: Evaluation = { remaining: EVALUATION_BUDGET, refusal: undefined };
  current = evaluation;
  try {
    const value = run();
    // mathjs could catch a refusal and carry on; the first one still decides the outcome.
    return evaluation.refusal ? { value: undefined, refusal: evaluation.refusal } : { value, refusal: undefined };
  } catch (error) {
    const refusal = evaluation.refusal ?? (error instanceof Refusal ? error : undefined);
    if (refusal) return { value: undefined, refusal };
    throw error;
  } finally {
    current = undefined;
  }
}

export function refuse(code: RefusalCode): never {
  const refusal = new Refusal(code);
  if (current) current.refusal ??= refusal;
  throw refusal;
}

// NaN passes: it comes from an argument mathjs itself refuses.
function capElements(count: number): void {
  if (count > MAX_MATH_ELEMENTS) refuse('too-large');
}

function capBits(bits: number): number {
  if (bits > MAX_BITS) refuse('too-large');
  return bits;
}

function bitLength(value: bigint): number {
  const magnitude = value < 0n ? -value : value;
  if (magnitude === 0n) return 0;
  const hex = magnitude.toString(16);
  return (hex.length - 1) * 4 + (32 - Math.clz32(Number.parseInt(hex.charAt(0), 16)));
}

// ---------------------------------------------------------------------------------------------------------------
// Weighing results

/** Number of leaves in a (possibly nested) plain array; a matrix inside counts once and is weighed on its own. */
function countLeaves(array: readonly unknown[]): number {
  let count = 0;
  for (const item of array) count += Array.isArray(item) ? countLeaves(item) : 1;
  return count;
}

function weigh(value: unknown, seen: Set<object>): number {
  switch (typeof value) {
    case 'string':
      if (value.length > MAX_TEXT_LENGTH) refuse('too-large');
      // Two bytes per character at worst.
      return 2 + Math.ceil(value.length / 4);
    case 'bigint':
      return 2 + Math.ceil(capBits(bitLength(value)) / 64);
    case 'object':
      break;
    default:
      return 1;
  }
  if (value === null) return 1;
  if (seen.has(value)) return 0;
  seen.add(value);
  if (isBigNumber(value)) {
    // The exponent is what integer algorithms (lcm, xgcd, bitwise operations, fixed notation) pay for in digits.
    if (value.isFinite() && !(Math.abs(value.e) <= MAX_DIGITS)) refuse('too-large');
    return 16 + value.d.length;
  }
  if (isFraction(value)) {
    const { n, d } = value as unknown as { n: bigint; d: bigint };
    return 16 + Math.ceil(capBits(bitLength(n) + bitLength(d)) / 64);
  }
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
  if (Object.getPrototypeOf(value) === Object.prototype) {
    let weight = 8;
    for (const item of Object.values(value)) weight += weigh(item, seen);
    return weight;
  }
  // Functions, help texts and the like: small and fixed.
  return 8;
}

/**
 * An index is how an assignment reaches into a matrix, and mathjs grows the matrix to fit it: `A[1e4, 1e4] = 1`
 * makes a matrix of 1e8 elements. A read of a matrix within the cap never needs an index past it.
 */
interface IndexLike {
  isObjectProperty(): boolean;
  max(): unknown[];
}

function checkIndex(index: IndexLike): void {
  if (index.isObjectProperty()) return;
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
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (isBigNumber(value) || isFraction(value)) return Number(value.valueOf());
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

function multiplyCount(args: readonly unknown[]): number {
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
  return shape.reduce((a, b) => a * b, 1);
}

function rangeCount(args: readonly unknown[]): number {
  let start: unknown, end: unknown, step: unknown;
  if (typeof args[0] === 'string') {
    // The text form is start:end or start:step:end.
    const parts = args[0].split(':').map((part) => Number(part.trim()));
    [start, end, step] = parts.length === 3 ? [parts[0], parts[2], parts[1]] : [parts[0], parts[1], 1];
  } else {
    // range(start, end), range(start, end, step) and range(start, end, includeEnd) all exist.
    [start, end, step] = [args[0], args[1], typeof args[2] === 'boolean' || args[2] === undefined ? 1 : args[2]];
  }
  const span = toNumber(end) - toNumber(start);
  const stride = toNumber(step);
  if (Number.isNaN(span) || Number.isNaN(stride) || stride === 0 || span * stride < 0) return 0;
  return Math.floor(span / stride) + 1;
}

/** log2 of an integer's magnitude: exact enough for the small bases that matter (2^33000 must pass). */
function log2Magnitude(value: bigint): number {
  const bits = bitLength(value);
  return bits <= 53 ? Math.log2(Math.abs(Number(value))) : bits;
}

/** Largest log2 magnitude of an integer among the leaves (bigint, fraction), for powers and shifts. */
function maxIntegerBits(value: unknown): number {
  let bits = 0;
  const visit = (item: unknown): void => {
    if (isMatrix(item)) visit(item.valueOf());
    else if (Array.isArray(item)) item.forEach(visit);
    else if (typeof item === 'bigint') bits = Math.max(bits, item === 0n ? 0 : log2Magnitude(item));
    else if (isFraction(item)) {
      const { n, d } = item as unknown as { n: bigint; d: bigint };
      bits = Math.max(bits, (n === 0n ? 0 : log2Magnitude(n)) + log2Magnitude(d));
    }
  };
  visit(value);
  return bits;
}

const maxMagnitude = (value: unknown): number =>
  numericLeaves(value).reduce((max, n) => Math.max(max, Number.isNaN(n) ? 0 : Math.abs(n)), 0);

function checkPower(base: unknown, exponent: unknown, matrixPower: boolean): void {
  let bits = maxIntegerBits(base);
  // In a matrix power even entries of 0 and 1 grow (the Fibonacci matrix), by about log2(rows) + 1 bits a step.
  if (matrixPower && isCollection(base) && containsExactNumbers(base)) {
    bits = Math.max(bits, 1) + Math.ceil(Math.log2(Math.max(shapeOf(base)[0] ?? 1, 1))) + 1;
  }
  if (bits > 0) capBits(bits * maxMagnitude(exponent));
}

function containsExactNumbers(value: unknown): boolean {
  let found = false;
  const visit = (item: unknown): void => {
    if (found) return;
    if (isMatrix(item)) visit(item.valueOf());
    else if (Array.isArray(item)) item.forEach(visit);
    else if (typeof item === 'bigint' || isFraction(item)) found = true;
  };
  visit(value);
  return found;
}

/** An upper bound of the digits of n choose k: at most min(k, n - k) factors of at most n each. */
const choiceDigits = (n: number, k: number): number => Math.min(k, n - k) * Math.log10(Math.max(n, 2));

function capDigits(digits: number): void {
  if (digits > MAX_DIGITS) refuse('too-large');
}

/** log10 of x!, by Stirling's formula: the number of digits a factorial or gamma value has. */
function factorialDigits(x: number): number {
  if (!(x > 1)) return 1;
  return (x + 0.5) * Math.log10(x) - x * Math.LOG10E + 0.4;
}

function optionsOf(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype
    ? (value as Record<string, unknown>)
    : undefined;
}

/** A requested precision above the text limit asks for a text above it. NaN passes: mathjs refuses it. */
function checkFormatOptions(option: unknown): void {
  const options = optionsOf(option);
  const values = options ? [options['precision'], options['wordSize']] : [option];
  for (const value of values)
    if (value !== undefined && Math.abs(toNumber(value)) > MAX_TEXT_LENGTH) refuse('too-large');
}

/**
 * Whether a BigNumber is written with all its integer digits: always in fixed, binary, octal and hexadecimal
 * notation, and in the automatic one when the caller moved its exponent limits beyond the usual range.
 */
function writesAllDigits(notation: unknown, options: Record<string, unknown> | undefined): boolean {
  if (notation === 'fixed' || notation === 'bin' || notation === 'oct' || notation === 'hex') return true;
  if (notation === 'exponential' || notation === 'engineering') return false;
  return Math.abs(toNumber(options?.['upperExp'] ?? 0)) > 21 || Math.abs(toNumber(options?.['lowerExp'] ?? 0)) > 21;
}

/**
 * Generous upper bound of the formatted text of a value: 80 characters per number, a BigNumber's digits when they
 * are all written (four characters per digit covers binary), plus its texts.
 */
function textEstimate(value: unknown, allDigits: boolean): number {
  if (typeof value === 'string') return value.length;
  if (isMatrix(value)) return textEstimate(value.valueOf(), allDigits);
  if (Array.isArray(value)) return value.reduce<number>((total, item) => total + textEstimate(item, allDigits) + 2, 2);
  if (isBigNumber(value)) return 80 + (allDigits && value.isFinite() ? 4 * Math.abs(value.e) : 0);
  const options = optionsOf(value);
  if (options) {
    return Object.entries(options).reduce(
      (total, [key, item]) => total + key.length + textEstimate(item, allDigits) + 4,
      2,
    );
  }
  return 80;
}

/**
 * A formatted text is checked against the text limit once it exists; this only keeps the text that is built from
 * being huge: ten thousand BigNumbers of 10,000 digits in fixed notation would be 100 million characters.
 */
const MAX_TEXT_ESTIMATE = 100 * MAX_TEXT_LENGTH;

function checkFormatted(value: unknown, option: unknown, notation?: string): void {
  checkFormatOptions(option);
  const options = optionsOf(option);
  if (textEstimate(value, writesAllDigits(notation ?? options?.['notation'], options)) > MAX_TEXT_ESTIMATE) {
    refuse('too-large');
  }
}

/** Counts the characters a format callback returns, which no argument tells in advance. */
function countingCallback(callback: (...args: unknown[]) => unknown): (...args: unknown[]) => unknown {
  let total = 0;
  return (...args) => {
    const text = callback(...args);
    total += typeof text === 'string' ? text.length : 1;
    if (total > MAX_TEXT_LENGTH) refuse('too-large');
    return text;
  };
}

/** random(size, min, max) takes the size first; random(min, max) makes one number. */
const sizeArgument = (value: unknown): number => (isCollection(value) ? productOfSizes([value]) : 1);

/**
 * Checks for the functions whose output can be far larger than their input. Functions whose output is at most about
 * as large as their input need no entry: the weighing of results catches them right after the call.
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
  random: (args) => {
    capElements(sizeArgument(args[0]));
  },
  randomInt: (args) => {
    capElements(sizeArgument(args[0]));
  },
  pickRandom: (args) => {
    // pickRandom(values, number), (values, weights, number), (values, number, weights) or (values, options).
    const options = optionsOf(args[1]);
    const number = options
      ? options['number']
      : [args[1], args[2]].find((arg) => arg !== undefined && !isCollection(arg));
    if (number !== undefined) capElements(toNumber(number));
  },
  range: (args) => {
    capElements(rangeCount(args));
  },
  resize: (args) => {
    capElements(productOfSizes([args[1]]));
  },
  matrixFromFunction: (args) => {
    capElements(productOfSizes([args[0]]));
  },
  diag: (args) => {
    const shape = shapeOf(args[0]);
    if (shape.length <= 1) capElements(((shape[0] ?? 1) + Math.abs(toNumber(args[1] ?? 0) || 0)) ** 2);
  },
  kron: (args) => {
    capElements(count(args[0]) * count(args[1]));
  },
  multiply: (args) => {
    multiplyCount(args);
  },
  setPowerset: (args) => {
    const n = count(args[0]);
    capElements(n > 30 ? Infinity : n * 2 ** Math.max(n - 1, 0) + 2 ** n);
  },
  setCartesian: (args) => {
    capElements(2 * count(args[0]) * count(args[1]));
  },
  freqz: (args) => {
    if (args[2] !== undefined && !isCollection(args[2])) capElements(toNumber(args[2]));
  },
  pow: (args) => {
    checkPower(args[0], args[1], true);
  },
  dotPow: (args) => {
    checkPower(args[0], args[1], false);
  },
  leftShift: (args) => {
    if (containsExactNumbers(args[0])) capBits(Math.max(maxIntegerBits(args[0]), 1) + maxMagnitude(args[1]));
  },
  // These fill a table of every smaller value, kept by mathjs between calls.
  stirlingS2: (args) => {
    capElements(toNumber(args[0]) * Math.min(toNumber(args[0]), toNumber(args[1])));
  },
  bellNumbers: (args) => {
    capElements(toNumber(args[0]) ** 2 / 2);
  },
  // The table of every smaller Bernoulli number costs about n^2 BigNumber steps, and far more as exact fractions
  // (bigint(400) took 3 s): 1,000 and 300 keep each under a second.
  bernoulli: (args) => {
    const n = toNumber(args[0]);
    if (typeof args[0] === 'number') capElements(n);
    else if (n > (isBigNumber(args[0]) ? 1_000 : 300)) refuse('too-large');
  },
  // mathjs multiplies these out one factor at a time, even when the result is far beyond any number type.
  combinations: (args) => {
    capDigits(choiceDigits(toNumber(args[0]), toNumber(args[1])));
  },
  combinationsWithRep: (args) => {
    capDigits(choiceDigits(toNumber(args[0]) + toNumber(args[1]) - 1, toNumber(args[1])));
  },
  composition: (args) => {
    capDigits(choiceDigits(toNumber(args[0]) - 1, toNumber(args[1]) - 1));
  },
  catalan: (args) => {
    capDigits(choiceDigits(2 * toNumber(args[0]), toNumber(args[0])));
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
  // As numbers these are computed in constant time (Infinity beyond 170!); as BigNumbers one factor at a time.
  factorial: (args) => {
    if (isBigNumber(args[0])) capDigits(factorialDigits(toNumber(args[0])));
  },
  gamma: (args) => {
    if (isBigNumber(args[0])) capDigits(factorialDigits(toNumber(args[0]) - 1));
  },
  solveODE: (args) => {
    // Every step keeps the time and a copy of the state; mathjs stops after maxIter steps (10,000 by default).
    const options = optionsOf(args[3]);
    const steps = options?.['maxIter'] === undefined ? 10_000 : toNumber(options['maxIter']);
    const size = Math.max(1, count(args[2]));
    if (!(steps * (size + 1) <= (current?.remaining ?? EVALUATION_BUDGET))) refuse('too-large');
  },
  format: (args) => {
    checkFormatted(args[0], args[1]);
  },
  print: (args) => {
    checkFormatOptions(args[2]);
    // Each placeholder can take in at most all of the values.
    const template = typeof args[0] === 'string' ? args[0] : '';
    const placeholders = template.split('$').length - 1;
    const options = optionsOf(args[2]);
    const each = textEstimate(args[1], writesAllDigits(options?.['notation'], options));
    if (template.length + placeholders * each > MAX_TEXT_ESTIMATE) refuse('too-large');
  },
  bin: (args) => {
    checkFormatted(args[0], args[1], 'bin');
  },
  oct: (args) => {
    checkFormatted(args[0], args[1], 'oct');
  },
  hex: (args) => {
    checkFormatted(args[0], args[1], 'hex');
  },
};

/** Functions whose matrix arguments are not combined element by element; the checks above or the result cover them. */
const NOT_ELEMENTWISE = new Set([
  'multiply',
  'kron',
  'concat',
  'deepEqual',
  'subset',
  'matrixFromRows',
  'matrixFromColumns',
  'setCartesian',
  'freqz',
  'zpk2tf',
]);

/** Returns the arguments to call the function with, or refuses. */
export function checkArguments(name: string, args: unknown[]): unknown[] {
  if (!NOT_ELEMENTWISE.has(name)) {
    const shapes = args.filter(isCollection).map(shapeOf);
    if (shapes.length >= 2) capElements(broadcastCount(shapes));
  }
  if (Object.hasOwn(CHECKS, name)) CHECKS[name]?.(args);
  // format(value, callback): the callback's texts are counted as they come.
  if (name === 'format' && typeof args[1] === 'function') {
    return [args[0], countingCallback(args[1] as (...callArgs: unknown[]) => unknown), ...args.slice(2)];
  }
  return args;
}

/** For the short-circuit operators and `map`, whose arguments arrive unevaluated: the same element-wise check. */
export function checkEvaluatedOperands(values: unknown[]): void {
  const shapes = values.filter(isCollection).map(shapeOf);
  if (shapes.length >= 2) capElements(broadcastCount(shapes));
}
