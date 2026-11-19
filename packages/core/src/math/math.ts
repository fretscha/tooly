import type { MathJsInstance, MathNode } from 'mathjs';
import { ToolError } from '../errors.ts';
import {
  MAX_TEXT_LENGTH,
  chargeResult,
  checkArguments,
  checkEvaluatedOperands,
  checkFinal,
  guard,
  refuse,
  useTypeTests,
  withBudget,
  type RefusalCode,
} from './bounds.ts';

export { MAX_MATH_ELEMENTS } from './bounds.ts';

const MESSAGES: Record<'invalid-expression' | RefusalCode, string> = {
  'invalid-expression': 'The expression is not valid or cannot be evaluated.',
  'function-disabled': 'The expression uses a function or a syntax that is not available here.',
  'too-large':
    'The calculation is too large: matrices and ranges have at most 10,000 elements, the result at most 10,000 characters, and one evaluation a fixed amount of memory.',
};

/**
 * The only functions an expression may call, operators included (`a + b` calls `add`). Each was looked at: its values
 * stay doubles, complex numbers, units, booleans and matrices of those, it takes no callback, and its cost is bounded
 * by the checks in bounds.ts and the evaluation budget. Not here, among others: anything that makes or reads text
 * (format, print, string, typeOf, natural comparison), arbitrary precision (bignumber, bigint, fraction), callbacks
 * (map, filter, forEach, apply, matrixFromFunction, solveODE), randomness (random, randomInt, pickRandom), the parser
 * and symbolic algebra, set functions, results that are objects (lup, qr, eigs, schur), iterative or table-building
 * functions without a bound of their own (stirlingS2, bellNumbers, bernoulli, catalan, composition), and the
 * instance's own machinery (import, config, typed, help, chain).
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
  'cbrt',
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
  'nthRoots',
  'round',
  'sign',
  'sqrt',
  'square',
  'xgcd',
  'invmod',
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
  // Matrices, including the transpose operator '
  'column',
  'concat',
  'count',
  'cross',
  'ctranspose',
  'transpose',
  'det',
  'diag',
  'diff',
  'dot',
  'fft',
  'ifft',
  'flatten',
  'identity',
  'inv',
  'kron',
  'matrix',
  'ones',
  'zeros',
  'range',
  'reshape',
  'resize',
  'rotate',
  'rotationMatrix',
  'row',
  'size',
  'sort',
  'squeeze',
  'trace',
  'matrixFromRows',
  'matrixFromColumns',
  'partitionSelect',
  'cumsum',
  'lusolve',
  'lsolve',
  'usolve',
  'pinv',
  'expm',
  'sqrtm',
  'clone',
  // Statistics
  'max',
  'min',
  'mean',
  'median',
  'mode',
  'prod',
  'quantileSeq',
  'std',
  'sum',
  'variance',
  'mad',
  'corr',
  // Probability and combinatorics on doubles
  'combinations',
  'combinationsWithRep',
  'permutations',
  'multinomial',
  'gamma',
  'lgamma',
  'erf',
  'zeta',
  'kldivergence',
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
  // Geometry and polynomials
  'distance',
  'polynomialRoot',
]);

/**
 * Functions the expression machinery calls by name without the expression naming them: `index` for every read
 * `A[i]`. Wrapped like the allowed ones, but an expression may not call them.
 */
const INTERNAL_FUNCTIONS = ['index'];

/** Operators that evaluate their own operands (to short-circuit), so their arguments arrive as expression nodes. */
const RAW_OPERATORS = new Set(['and', 'or', 'bitAnd', 'bitOr']);

type AnyFunction = (...args: unknown[]) => unknown;
interface TypedFunction extends AnyFunction {
  signatures: Record<string, AnyFunction>;
}
interface RawArgsFunction extends AnyFunction {
  rawArgs?: boolean;
}
interface ExpressionNode {
  compile(): { evaluate(scope: unknown): unknown };
}
interface Internals {
  expression: { mathWithTransform: Record<string, unknown> };
  typed: ((name: string, signatures: Record<string, AnyFunction>) => AnyFunction) & {
    isTypedFunction(value: unknown): value is TypedFunction;
  };
  ConstantNode: new (value: unknown) => ExpressionNode;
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

/**
 * Calls `fn`, with the arguments checked first and the result weighed after. A signature that ends in a rest
 * parameter (`...any`) receives the rest as one array, which the checks see spread out like the call was written.
 */
function guarded(name: string, fn: AnyFunction, signature = ''): AnyFunction {
  const parameters = signature === '' ? 0 : signature.split(',').length;
  const rest = signature.split(',').at(-1)?.trim().startsWith('...') ?? false;
  return function (this: unknown, ...args: unknown[]) {
    guard(() => {
      if (!rest) {
        checkArguments(name, args);
        return;
      }
      const restArgs = args[parameters - 1];
      const spread = Array.isArray(restArgs) ? (restArgs as unknown[]) : [restArgs];
      checkArguments(name, [...args.slice(0, parameters - 1), ...spread]);
    });
    const result = fn.apply(this, args);
    guard(() => {
      chargeResult(result);
    });
    return result;
  };
}

/** The short-circuit operators get unevaluated operands: evaluated here once, checked, then passed on as constants. */
function guardedRaw(fn: RawArgsFunction, internals: Internals, math: MathJsInstance): RawArgsFunction {
  const constant = (value: unknown): ExpressionNode => new internals.ConstantNode(value);
  const wrapper: RawArgsFunction = function (this: unknown, ...call: unknown[]) {
    const [nodes, namespace, scope] = call as [ExpressionNode[], unknown, unknown];
    let args = nodes;
    if (nodes.length === 2) {
      // The same order of evaluation as mathjs: the right operand only when the left one does not decide.
      const [left, right] = nodes as [ExpressionNode, ExpressionNode];
      const leftValue = left.compile().evaluate(scope);
      if (Array.isArray(leftValue) || math.isMatrix(leftValue)) {
        const rightValue = right.compile().evaluate(scope);
        guard(() => {
          checkEvaluatedOperands([leftValue, rightValue]);
        });
        args = [constant(leftValue), constant(rightValue)];
      } else {
        args = [constant(leftValue), right];
      }
    }
    const result = fn.call(this, args, namespace, scope);
    guard(() => {
      chargeResult(result);
    });
    return result;
  };
  wrapper.rawArgs = true;
  return wrapper;
}

async function buildInstance(): Promise<Instance> {
  const { all, create } = await import('mathjs');
  // The type allows a build without the factory list; the full build always has it.
  if (!all) throw new Error('mathjs was loaded without its factory functions.');
  const math = create(all);
  useTypeTests(math);
  const internals = math as unknown as Internals & Record<string, unknown>;
  const namespace = internals.expression.mathWithTransform;
  const reserved = new Set([...Object.keys(math), ...Object.keys(namespace)]);
  const constants = new Set(
    Object.keys(namespace).filter((name) => {
      const value = namespace[name];
      return typeof value === 'number' || typeof value === 'boolean' || math.isComplex(value) || math.isUnit(value);
    }),
  );
  // Everything an allowed expression can call lives in the expression namespace, which compiled expressions read.
  for (const name of [...ALLOWED_FUNCTIONS, ...INTERNAL_FUNCTIONS]) {
    const fn = namespace[name];
    if (internals.typed.isTypedFunction(fn)) {
      const signatures = Object.fromEntries(
        Object.entries(fn.signatures).map(([signature, implementation]) => [
          signature,
          guarded(name, implementation, signature),
        ]),
      );
      namespace[name] = internals.typed(name, signatures);
    } else if (typeof fn === 'function' && (fn as RawArgsFunction).rawArgs && RAW_OPERATORS.has(name)) {
      namespace[name] = guardedRaw(fn as RawArgsFunction, internals, math);
    } else if (typeof fn === 'function' && !(fn as RawArgsFunction).rawArgs) {
      namespace[name] = guarded(name, fn as AnyFunction);
    } else {
      throw new Error(`The math evaluator found no plain function named ${name} in mathjs.`);
    }
  }
  return { math, parse: math.parse.bind(math), reserved, constants };
}

/** Names inherited from Object or Function, which mathjs resolves through the prototype chain before refusing. */
const inherited = (name: string): boolean => name in Object.prototype || name in Function.prototype;

/**
 * Refuses, before anything runs, every node of the parsed expression that is not on the allowlist. Node types are
 * named one by one, so a type that a later mathjs adds is refused by default.
 */
function checkTree(root: MathNode, { reserved, constants }: Instance): void {
  const checkName = (name: string, asValue: boolean): void => {
    if (inherited(name)) refuse('function-disabled');
    if (!reserved.has(name) || ALLOWED_FUNCTIONS.has(name)) return;
    if (asValue && constants.has(name)) return;
    refuse('function-disabled');
  };
  const visit = (node: MathNode): void => {
    const n = node as unknown as Record<string, unknown>;
    switch (node.type) {
      case 'ConstantNode':
        // Numbers and booleans only: no text, no null.
        if (typeof n['value'] !== 'number' && typeof n['value'] !== 'boolean') refuse('function-disabled');
        break;
      case 'SymbolNode':
        checkName(n['name'] as string, true);
        break;
      case 'OperatorNode':
        checkName(n['fn'] as string, false);
        break;
      case 'RelationalNode':
        for (const fn of n['conditionals'] as string[]) checkName(fn, false);
        break;
      case 'FunctionNode':
        // A call of a function named by a plain symbol; never a method call such as `A.resize(...)`.
        if ((n['fn'] as MathNode).type !== 'SymbolNode') refuse('function-disabled');
        break;
      case 'AssignmentNode':
        // `x = ...` only: no assignment through an index or a property.
        if (n['index'] || (n['object'] as MathNode).type !== 'SymbolNode') refuse('function-disabled');
        break;
      case 'FunctionAssignmentNode':
        checkName(n['name'] as string, false);
        for (const param of n['params'] as string[]) checkName(param, true);
        break;
      case 'AccessorNode':
        // A read such as `A[2, 3]`; never a property such as `x.y`.
        if ((n['index'] as MathNode).type !== 'IndexNode') refuse('function-disabled');
        break;
      case 'IndexNode':
        if (n['dotNotation']) refuse('function-disabled');
        break;
      case 'ArrayNode':
      case 'BlockNode':
      case 'ConditionalNode':
      case 'ParenthesisNode':
      case 'RangeNode':
        break;
      default:
        refuse('function-disabled');
    }
    node.forEach((child) => {
      visit(child);
    });
  };
  visit(root);
}

const FORMAT = { precision: 14, lowerExp: -7, upperExp: 15 } as const;

/**
 * Counts the result text before it is built, every mention of a value again (a matrix named in 400 statements is
 * written out 400 times), and refuses as soon as the count passes the limit.
 */
function checkResultText(math: MathJsInstance, value: unknown): void {
  let length = 0;
  const add = (characters: number): void => {
    length += characters;
    if (length > MAX_TEXT_LENGTH) refuse('too-large');
  };
  const visit = (item: unknown): void => {
    if (math.isResultSet(item)) {
      visit(item.entries);
    } else if (typeof item === 'function') {
      add(math.format(item).length);
    } else if (math.isMatrix(item)) {
      visit(item.valueOf());
    } else if (Array.isArray(item)) {
      add(2);
      for (const entry of item) {
        visit(entry);
        add(2);
      }
    } else {
      add(math.format(item, FORMAT).length);
    }
  };
  visit(value);
}

/**
 * The result as text. mathjs writes a result set (several statements) with each entry's own toString, which ignores
 * the precision and prints a user function's source; each entry is formatted like a single result instead.
 */
function formatResult(math: MathJsInstance, value: unknown): string {
  if (!math.isResultSet(value)) return math.format(value, FORMAT);
  return `[${value.entries.map((entry) => math.format(entry, FORMAT)).join(', ')}]`;
}

function fail(code: 'invalid-expression' | RefusalCode): never {
  throw new ToolError(code, MESSAGES[code], { field: 'expression' });
}

/**
 * Evaluates an expression of mathjs's language, restricted to the allowlist, with a fresh scope; the result as mathjs
 * formats it. What mathjs throws for the expression is `invalid-expression` with a fixed message, because mathjs
 * quotes the expression. An error of the guard code itself is thrown as it is, so the caller reports it as an
 * internal failure (the server logs its name, message and stack, never the input).
 */
export async function evaluateMath(expression: string): Promise<string> {
  instance ??= buildInstance();
  const loaded = await instance;
  const { math } = loaded;
  let tree: MathNode;
  try {
    tree = loaded.parse(expression);
  } catch {
    fail('invalid-expression');
  }
  const outcome = withBudget(() => {
    checkTree(tree, loaded);
    // A Map, never a plain object: no prototype to reach through, and nothing kept from the previous evaluation.
    const value: unknown = tree.compile().evaluate(new Map());
    guard(() => {
      checkFinal(value);
      checkResultText(math, value);
    });
    return value;
  });
  switch (outcome.kind) {
    case 'refused':
      return fail(outcome.refusal.code);
    case 'failed':
      return fail('invalid-expression');
    case 'internal':
      throw outcome.error;
    case 'value': {
      const text = formatResult(math, outcome.value);
      // Already counted before it was built; this only guards the count itself.
      if (text.length > MAX_TEXT_LENGTH) fail('too-large');
      return text;
    }
  }
}
