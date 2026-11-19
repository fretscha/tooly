import type { MathJsInstance, MathNode } from 'mathjs';
import { ToolError } from '../errors.ts';
import {
  MAX_TEXT_LENGTH,
  ascend,
  countCall,
  countFactors,
  descend,
  guard,
  refuse,
  withBudget,
  type RefusalCode,
} from './bounds.ts';

const MESSAGES: Record<'invalid-expression' | RefusalCode, string> = {
  'invalid-expression': 'The expression is not valid or cannot be evaluated.',
  'function-disabled': 'The expression uses a function, a name or a syntax that is not available here.',
  'too-large':
    'The calculation is too large: units of at most 32 factors, at most 10,000 characters of result, and a fixed number of steps and of unit factors in total.',
  'too-deep': 'The expression is nested too deeply, or its functions call each other too deeply.',
};

/**
 * The only functions an expression may call, operators included (`a + b` calls `add`). The tool is scalar-only: every
 * value is a double, a complex number, a unit or a boolean. Numbers, complex numbers and booleans are constant-size;
 * a unit is bounded by MAX_UNIT_FACTORS. Each function here was read in the mathjs 15.2.0 source and takes and
 * returns scalars only (a variadic one such as `max(1, 2, 3)` collects its arguments, whose number the
 * 1,000-character input bounds), allocates nothing sized by an argument's magnitude, and keeps no state between
 * calls. Some loop as long as an argument says (`isPrime`, `combinations`, `permutations`): that costs time only,
 * which the 5 s limit covers in the browser and on the server.
 */
export const ALLOWED_FUNCTIONS: ReadonlySet<string> = new Set([
  // Arithmetic, including the operators + - * / ^ mod ! .* ./ .^
  'add',
  'subtract',
  'multiply',
  'divide',
  'unaryMinus',
  'unaryPlus',
  'pow',
  'mod',
  'factorial',
  'dotMultiply',
  'dotDivide',
  'dotPow',
  'abs',
  'ceil',
  'cube',
  'exp',
  'expm1',
  'fix',
  'floor',
  'gcd',
  'hypot',
  'lcm',
  'log',
  'log10',
  'log1p',
  'log2',
  'norm',
  'nthRoot',
  'round',
  'sign',
  'sqrt',
  'square',
  'invmod',
  'clone',
  // Bitwise and logical operators
  'bitAnd',
  'bitNot',
  'bitOr',
  'bitXor',
  'leftShift',
  'rightArithShift',
  'rightLogShift',
  'and',
  'or',
  'not',
  'xor',
  // Comparison
  'compare',
  'equal',
  'unequal',
  'larger',
  'largerEq',
  'smaller',
  'smallerEq',
  'deepEqual',
  // Complex numbers
  'arg',
  'conj',
  'im',
  're',
  'complex',
  // Trigonometry
  'acos',
  'acosh',
  'acot',
  'acoth',
  'acsc',
  'acsch',
  'asec',
  'asech',
  'asin',
  'asinh',
  'atan',
  'atan2',
  'atanh',
  'cos',
  'cosh',
  'cot',
  'coth',
  'csc',
  'csch',
  'sec',
  'sech',
  'sin',
  'sinh',
  'tan',
  'tanh',
  // Units (the operator `to`) and conversion
  'to',
  'number',
  'boolean',
  // Statistics over their arguments
  'max',
  'min',
  'mean',
  'median',
  'prod',
  'sum',
  'std',
  'variance',
  'mad',
  // Special functions and combinatorics on doubles
  'gamma',
  'lgamma',
  'erf',
  'zeta',
  'combinations',
  'combinationsWithRep',
  'permutations',
  // Number tests
  'isPrime',
  'isInteger',
  'isNegative',
  'isPositive',
  'isZero',
  'isNaN',
  'isNumeric',
  'hasNumericValue',
  'isFinite',
  'isBounded',
]);

type AnyFunction = (...args: unknown[]) => unknown;
interface TypedFunction extends AnyFunction {
  signatures: Record<string, AnyFunction>;
}
/** What mathjs calls with the unevaluated operands of `and`, `or`, `&` and `|`, so that they can short-circuit. */
type RawFunction = ((args: MathNode[], math: unknown, scope: unknown) => unknown) & { rawArgs?: boolean };
type Evaluator = (scope: Map<string, unknown>, args: unknown, context: unknown) => unknown;
interface Internals {
  FunctionAssignmentNode: { prototype: { _compile?: (math: unknown, argNames: unknown) => Evaluator } };
  expression: { mathWithTransform: Record<string, unknown> };
  typed: ((name: string, signatures: Record<string, AnyFunction>) => AnyFunction) & {
    isTypedFunction(value: unknown): value is TypedFunction;
  };
}

interface Instance {
  math: MathJsInstance;
  parse: (expression: string) => MathNode;
  /** Names of the instance and its expression namespace: an expression may use one only if it is allowed. */
  reserved: ReadonlySet<string>;
  /** Constants of the namespace an expression may use: numbers, booleans, complex numbers and units. */
  constants: ReadonlySet<string>;
}

// mathjs takes a quarter of a second to load, so it is loaded on the first evaluation, not with the rest of core:
// every server thread and every CLI run imports core.
let instance: Promise<Instance> | undefined;

const isScalar = (math: MathJsInstance, value: unknown): boolean =>
  typeof value === 'number' || typeof value === 'boolean' || math.isComplex(value) || math.isUnit(value);

/**
 * Factors a unit may have. mathjs appends both operands' factors when it multiplies or divides units and never merges
 * them (`cm * cm` keeps two `cm` entries), so `x = x * x` doubles a unit's size each time: 26 squarings fill a 256 MB
 * heap. Every other unit operation keeps or replaces the factor list (`^` scales the powers, `to` takes the target's
 * list), and a unit's value is a number or a complex number. Honest units need a handful of factors
 * (`kg m^2 / (s^3 A)` has four, `2 kg * 9.81 m/s^2 to N` three before `to`); 32 leaves room for long chains of them.
 * A product is refused before it is built, from the factors of its operands, and every other result is checked, so
 * no value an expression can hold has more than 32 factors. Inside one call mathjs builds at most twice that
 * (`variance` squares its arguments).
 */
const MAX_UNIT_FACTORS = 32;

/** The functions whose result has the factors of all their unit arguments: the operators `*`, `/`, `.*`, `./`. */
const PRODUCTS: ReadonlySet<string> = new Set(['multiply', 'divide', 'dotMultiply', 'dotDivide', 'prod']);

const unitFactors = (math: MathJsInstance, value: unknown): number => (math.isUnit(value) ? value.units.length : 0);

/** Refuses a unit above the factor cap. */
function capUnit(math: MathJsInstance, value: unknown): void {
  if (unitFactors(math, value) > MAX_UNIT_FACTORS) refuse('too-large');
}

/** A function the user defined in the expression; mathjs gives it its signature as `syntax`. */
const isUserFunction = (value: unknown): boolean =>
  typeof value === 'function' && typeof (value as { syntax?: unknown }).syntax === 'string';

class OutsideAllowedKinds extends Error {
  constructor() {
    super('The math evaluator produced a value outside the allowed kinds.');
    this.name = 'OutsideAllowedKinds';
  }
}

/**
 * The second line behind the allowlist: a result, and every entry of a multi-statement result, is a scalar or a
 * user function. Anything else means the allowlist let something through, and is thrown as an internal error.
 */
export function assertScalarResult(math: MathJsInstance, value: unknown): void {
  const entries = math.isResultSet(value) ? value.entries : [value];
  for (const entry of entries) {
    if (!isScalar(math, entry) && !isUserFunction(entry)) throw new OutsideAllowedKinds();
    capUnit(math, entry);
  }
}

/**
 * Wraps one implementation of an allowed function: counts the call, refuses callbacks (also among the arguments a
 * variadic signature collects into one array), refuses a product of units above the factor cap before mathjs builds
 * it, and checks the result's kind and size.
 */
function guarded(math: MathJsInstance, name: string, fn: AnyFunction): AnyFunction {
  const isFunction = (arg: unknown): boolean =>
    typeof arg === 'function' || (Array.isArray(arg) && arg.some((item) => typeof item === 'function'));
  const product = PRODUCTS.has(name);
  return function (this: unknown, ...args: unknown[]) {
    guard(() => {
      countCall();
      if (args.some(isFunction)) refuse('function-disabled');
      if (!product) return;
      let factors = 0;
      for (const arg of args.flat()) factors += unitFactors(math, arg);
      if (factors > MAX_UNIT_FACTORS) refuse('too-large');
    });
    const result = fn.apply(this, args);
    guard(() => {
      if (!isScalar(math, result)) throw new OutsideAllowedKinds();
      capUnit(math, result);
      countFactors(unitFactors(math, result));
    });
    return result;
  };
}

/** The four functions mathjs calls with unevaluated operands, by name and as the operators `and`, `or`, `&`, `|`. */
const SHORT_CIRCUITS: ReadonlySet<string> = new Set(['and', 'or', 'bitAnd', 'bitOr']);

/**
 * Wraps a short-circuit function. mathjs hands it the operand nodes and it evaluates them itself, so the checks of
 * `guarded` are made around it: the call is counted, a function is refused as the value of every operand it
 * evaluates (an operand it skips, as in `true or g`, has no value), and the result's kind is checked. The stand-in
 * operands offer only what the mathjs transforms use: `compile().evaluate(scope)`.
 */
function guardedShortCircuit(math: MathJsInstance, fn: RawFunction): RawFunction {
  const checked = (node: MathNode) => ({
    compile: () => {
      const code = node.compile();
      return {
        evaluate: (scope: object): unknown => {
          const value: unknown = code.evaluate(scope);
          if (typeof value === 'function') guard(() => refuse('function-disabled'));
          return value;
        },
      };
    },
  });
  const wrapped: RawFunction = (args, namespace, scope) => {
    guard(countCall);
    // mathjs would ignore a third operand unseen; thrown outside `guard`, this is a fault of the expression.
    if (args.length > 2) throw new TypeError('A short-circuit function takes two operands.');
    const result = fn(args.map(checked) as unknown as MathNode[], namespace, scope);
    guard(() => {
      if (!isScalar(math, result)) throw new OutsideAllowedKinds();
    });
    return result;
  };
  wrapped.rawArgs = true;
  return wrapped;
}

/**
 * What a level of nesting weighs, in the unit of MAX_DEPTH (bounds.ts): four for the stack mathjs needs to evaluate
 * the node, plus one for each operand, which is a value the level keeps while the others are evaluated and which
 * mathjs passes on the stack; a leaf weighs one. A short-circuit weighs four times that: mathjs compiles its
 * operands anew on every call. The weights were fitted to the stack each kind of node took in Chrome's worker, so
 * that no shape of recursion reaches the stack's end with fewer than 17,000 levels (see the task report). The
 * weight of a tree is that of its heaviest path from the root to a leaf. A user function's body counts where the
 * function is called, not where it is defined.
 */
function nestingWeight(node: MathNode): number {
  if (node.type === 'FunctionAssignmentNode') return 1;
  let operands = 0;
  let deepest = 0;
  node.forEach((child) => {
    operands++;
    deepest = Math.max(deepest, nestingWeight(child));
  });
  if (operands === 0) return 1;
  const n = node as unknown as { fn?: unknown; name?: unknown };
  const called = node.type === 'OperatorNode' ? n.fn : node.type === 'FunctionNode' ? (n.fn as typeof n).name : '';
  return (4 + operands) * (SHORT_CIRCUITS.has(called as string) ? 4 : 1) + deepest;
}

/** What a call of a user function weighs besides its body and parameters: the stack of the call itself. */
const CALL_WEIGHT = 14;

/**
 * Makes every call of a user function open the levels of its body, one per parameter (each a value the call keeps)
 * and CALL_WEIGHT, so that recursion ends in `too-deep` at the same depth on every surface instead of at the engine's stack
 * limit. mathjs creates a user function in one place only, the compiled FunctionAssignmentNode, which stores it in
 * the scope and returns it; both are replaced by the counting function here, so no uncounted one can be reached: not
 * by mutual recursion, not as an argument, not after a redefinition.
 */
function countUserCalls(internals: Internals): void {
  const prototype = internals.FunctionAssignmentNode.prototype;
  const compile = prototype._compile;
  if (typeof compile !== 'function') throw new Error('The math evaluator found no function compiler in mathjs.');
  prototype._compile = function (this: MathNode, math: unknown, argNames: unknown): Evaluator {
    const define = compile.call(this, math, argNames);
    const { name, params, expr } = this as unknown as { name: string; params: string[]; expr: MathNode };
    const levels = CALL_WEIGHT + params.length + nestingWeight(expr);
    return (scope, args, context) => {
      const fn = define(scope, args, context) as AnyFunction & { syntax: string };
      const counted = (...values: unknown[]): unknown => {
        descend(levels);
        try {
          return fn(...values);
        } finally {
          ascend(levels);
        }
      };
      // mathjs formats a function by this property, and the result check knows a user function by it.
      counted.syntax = fn.syntax;
      scope.set(name, counted);
      return counted;
    };
  };
}

async function buildInstance(): Promise<Instance> {
  const { all, create } = await import('mathjs');
  // The type allows a build without the factory list; the full build always has it.
  if (!all) throw new Error('mathjs was loaded without its factory functions.');
  const math = create(all);
  const internals = math as unknown as Internals & Record<string, unknown>;
  const namespace = internals.expression.mathWithTransform;
  const reserved = new Set([...Object.keys(math), ...Object.keys(namespace)]);
  const constants = new Set(Object.keys(namespace).filter((name) => isScalar(math, namespace[name])));
  countUserCalls(internals);
  // Compiled expressions read the expression namespace, so the wrapped copies are what an expression calls.
  for (const name of ALLOWED_FUNCTIONS) {
    const fn = namespace[name];
    if (internals.typed.isTypedFunction(fn)) {
      const signatures = Object.fromEntries(
        Object.entries(fn.signatures).map(([signature, implementation]) => [
          signature,
          guarded(math, name, implementation),
        ]),
      );
      namespace[name] = internals.typed(name, signatures);
    } else if (SHORT_CIRCUITS.has(name) && typeof fn === 'function' && (fn as RawFunction).rawArgs) {
      namespace[name] = guardedShortCircuit(math, fn as RawFunction);
    } else {
      throw new Error(`The math evaluator found no typed function named ${name} in mathjs.`);
    }
  }
  return { math, parse: math.parse.bind(math), reserved, constants };
}

/**
 * Levels the parsed expression may have from its root to its deepest part, function bodies included. mathjs compiles
 * a tree by recursion, one level at a time, so a deep tree overflows a small stack before anything is evaluated:
 * Chrome's worker overflowed above 832 levels on its first evaluation, Node's main thread above 1,664. A chain of
 * operators has one level per operator, so this also ends a sum of more than 250 terms written with `+`.
 */
const MAX_TREE_LEVELS = 250;

/** Names inherited from Object or Function, which mathjs resolves through the prototype chain before refusing. */
const inherited = (name: string): boolean => name in Object.prototype || name in Function.prototype;

/**
 * Refuses, before anything runs, every node of the parsed expression that is not on the allowlist. Node types are
 * named one by one, so a type that a later mathjs adds is refused by default; so is every node that makes or reads
 * a collection (array literals, ranges, index reads), text, an object or a property.
 */
function checkTree(root: MathNode, { reserved, constants }: Instance): void {
  // A name of mathjs's own may be called only if it is an allowed function, read only if it is an allowed constant,
  // and given a new value in the evaluation's own scope (shadowing it) if it is either.
  const checkName = (name: string, use: 'call' | 'value' | 'define'): void => {
    if (inherited(name)) refuse('function-disabled');
    if (!reserved.has(name)) return;
    if (use !== 'value' && ALLOWED_FUNCTIONS.has(name)) return;
    if (use !== 'call' && constants.has(name)) return;
    refuse('function-disabled');
  };
  const visit = (node: MathNode, level = 1): void => {
    if (level > MAX_TREE_LEVELS) refuse('too-deep');
    const n = node as unknown as Record<string, unknown>;
    switch (node.type) {
      case 'ConstantNode':
        if (typeof n['value'] !== 'number' && typeof n['value'] !== 'boolean') refuse('function-disabled');
        break;
      case 'SymbolNode':
        checkName(n['name'] as string, 'value');
        break;
      case 'OperatorNode':
        checkName(n['fn'] as string, 'call');
        break;
      case 'RelationalNode':
        for (const fn of n['conditionals'] as string[]) checkName(fn, 'call');
        break;
      case 'FunctionNode': {
        // A call of a function named by a plain symbol; never a method call such as `A.resize(...)`.
        const fn = n['fn'] as MathNode;
        if (fn.type !== 'SymbolNode') refuse('function-disabled');
        checkName((fn as unknown as { name: string }).name, 'call');
        for (const arg of n['args'] as MathNode[]) visit(arg, level + 1);
        return;
      }
      case 'AssignmentNode': {
        // `x = ...` only: no assignment through an index or a property.
        const target = n['object'] as MathNode;
        if (n['index'] || target.type !== 'SymbolNode') refuse('function-disabled');
        checkName((target as unknown as { name: string }).name, 'define');
        visit(n['value'] as MathNode, level + 1);
        return;
      }
      case 'FunctionAssignmentNode':
        checkName(n['name'] as string, 'define');
        for (const param of n['params'] as string[]) checkName(param, 'value');
        break;
      case 'BlockNode':
      case 'ConditionalNode':
      case 'ParenthesisNode':
        break;
      default:
        refuse('function-disabled');
    }
    node.forEach((child) => {
      visit(child, level + 1);
    });
  };
  visit(root);
}

/**
 * Brackets that may be open at once in the text, counted before mathjs parses it. Its parser takes more stack for a
 * bracket than for any other nesting, so the text alone overflowed it on one surface and not on another: Chrome's
 * worker above 112 round brackets on its first evaluation, Node's main thread above 228. Brackets inside a text literal
 * are counted too; such an expression is refused in any case.
 */
const MAX_OPEN_BRACKETS = 24;

function openBrackets(expression: string): number {
  let open = 0;
  let most = 0;
  for (const character of expression) {
    if ('([{'.includes(character)) most = Math.max(most, ++open);
    else if (')]}'.includes(character) && open > 0) open--;
  }
  return most;
}

const FORMAT = { precision: 14, lowerExp: -7, upperExp: 15 } as const;

/**
 * The result as text, counted as it is written. Each entry of a multi-statement result is formatted like a single
 * result: mathjs's own text for it ignores the precision and prints a user function's source.
 */
function formatResult(math: MathJsInstance, value: unknown): string {
  if (!math.isResultSet(value)) {
    const text = math.format(value, FORMAT);
    if (text.length > MAX_TEXT_LENGTH) refuse('too-large');
    return text;
  }
  const parts: string[] = [];
  let length = 2;
  for (const entry of value.entries) {
    const text = math.format(entry, FORMAT);
    length += text.length + 2;
    if (length > MAX_TEXT_LENGTH) refuse('too-large');
    parts.push(text);
  }
  return `[${parts.join(', ')}]`;
}

function fail(code: 'invalid-expression' | RefusalCode): never {
  throw new ToolError(code, MESSAGES[code], { field: 'expression' });
}

/**
 * Evaluates a scalar expression of mathjs's language, restricted to the allowlist, with a fresh scope; the result as
 * mathjs formats it. What mathjs throws for the expression is `invalid-expression` with a fixed message, because
 * mathjs quotes the expression. An error of the evaluator's own code is thrown as it is, so the caller reports it as
 * an internal failure (the server logs its name, message and stack, never the input).
 */
export async function evaluateMath(expression: string): Promise<string> {
  instance ??= buildInstance();
  const loaded = await instance;
  const { math } = loaded;
  if (openBrackets(expression) > MAX_OPEN_BRACKETS) fail('too-deep');
  let tree: MathNode;
  try {
    tree = loaded.parse(expression);
  } catch {
    fail('invalid-expression');
  }
  const outcome = withBudget(() => {
    guard(() => {
      checkTree(tree, loaded);
      // The expression's own nesting stays open for the whole evaluation.
      descend(nestingWeight(tree));
    });
    // A Map, never a plain object: no prototype to reach through, and nothing kept from the previous evaluation.
    const value: unknown = tree.compile().evaluate(new Map());
    return guard(() => {
      assertScalarResult(math, value);
      return formatResult(math, value);
    });
  });
  switch (outcome.kind) {
    case 'refused':
      return fail(outcome.refusal.code);
    case 'failed':
      return fail('invalid-expression');
    case 'internal':
      throw outcome.error;
    case 'value':
      return outcome.value;
  }
}
