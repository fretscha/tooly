import type { MathJsInstance } from 'mathjs';
import { ToolError } from '../errors.ts';
import {
  MAX_TEXT_LENGTH,
  chargeResult,
  checkArguments,
  checkEvaluatedOperands,
  checkFinal,
  refuse,
  useTypeTests,
  withBudget,
  type RefusalCode,
} from './bounds.ts';

export { MAX_MATH_ELEMENTS } from './bounds.ts';

const MESSAGES: Record<'invalid-expression' | RefusalCode, string> = {
  'invalid-expression': 'The expression is not valid or cannot be evaluated.',
  'function-disabled': 'The expression uses a function that is not available here.',
  'too-large':
    'The calculation is too large: matrices, ranges and texts have at most 10,000 elements, integers at most 10,000 digits, the result at most 10,000 characters, and one evaluation a fixed amount of memory.',
};

/**
 * Functions an expression may not call. mathjs's own security page ("Less vulnerable expression parser") names eight:
 * import, createUnit and reviver change or extend the shared instance, and evaluate, parse, simplify, derivative and
 * resolve turn text into expression trees. compile and parser (and chain, below) are the other entry points to the
 * parser. The rest go beyond the page: they parse a text into an expression tree as simplify does, and config
 * (below) would change the instance for every later evaluation. `import` comes last because replacing it ends the use
 * of mathjs's own import.
 */
const DISABLED = [
  'createUnit',
  'reviver',
  'evaluate',
  'parse',
  'simplify',
  'derivative',
  'resolve',
  'compile',
  'parser',
  'simplifyCore',
  'simplifyConstant',
  'rationalize',
  'symbolicEqual',
  'leafCount',
  'import',
] as const;

/** Reachable from expressions only through the expression namespace (see buildInstance). */
const DISABLED_IN_NAMESPACE = ['chain', 'config'] as const;

/** Operators that evaluate their own operands (to short-circuit), so their arguments arrive as expression nodes. */
const RAW_OPERATORS = new Set(['and', 'or', 'bitAnd', 'bitOr', 'nullish']);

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
  isMatrix(value: unknown): boolean;
}

interface Instance {
  evaluate: (expression: string, scope: Map<string, unknown>) => unknown;
  math: MathJsInstance;
}

// mathjs takes a quarter of a second to load, so it is loaded on the first evaluation, not with the rest of core:
// every server thread and every CLI run imports core.
let instance: Promise<Instance> | undefined;

function disabled(): never {
  refuse('function-disabled');
}

/**
 * Calls `fn`, with the arguments checked first and the result weighed after. A signature that ends in a rest
 * parameter (`...any`) receives the rest as one array, which the checks see spread out like the call was written.
 */
function guarded(name: string, fn: AnyFunction, signature = ''): AnyFunction {
  const parameters = signature === '' ? 0 : signature.split(',').length;
  const rest = signature.split(',').at(-1)?.trim().startsWith('...') ?? false;
  return function (this: unknown, ...args: unknown[]) {
    if (rest) {
      const restArgs = args[parameters - 1];
      checkArguments(name, [
        ...args.slice(0, parameters - 1),
        ...(Array.isArray(restArgs) ? (restArgs as unknown[]) : [restArgs]),
      ]);
    } else {
      args = checkArguments(name, args);
    }
    const result = fn.apply(this, args);
    chargeResult(result);
    return result;
  };
}

/** Same for a function that gets its arguments as unevaluated nodes: evaluates them once itself to check them. */
function guardedRaw(name: string, fn: RawArgsFunction, internals: Internals): RawArgsFunction {
  const constant = (value: unknown): ExpressionNode => new internals.ConstantNode(value);
  const wrapper: RawArgsFunction = function (this: unknown, ...call: unknown[]) {
    const [nodes, math, scope] = call as [ExpressionNode[], unknown, unknown];
    let args = nodes;
    if (name === 'map' && nodes.length > 2) {
      // map(A, B, callback) broadcasts A and B like an element-wise operator.
      const values = nodes.slice(0, -1).map((node) => node.compile().evaluate(scope));
      checkEvaluatedOperands(values);
      args = [...values.map(constant), ...nodes.slice(-1)];
    } else if (RAW_OPERATORS.has(name) && nodes.length === 2) {
      // The same order of evaluation as mathjs: the right operand only when the left one does not decide.
      const [left, right] = nodes as [ExpressionNode, ExpressionNode];
      const leftValue = left.compile().evaluate(scope);
      if (Array.isArray(leftValue) || internals.isMatrix(leftValue)) {
        const rightValue = right.compile().evaluate(scope);
        checkEvaluatedOperands([leftValue, rightValue]);
        args = [constant(leftValue), constant(rightValue)];
      } else {
        args = [constant(leftValue), right];
      }
    }
    const result = fn.call(this, args, math, scope);
    chargeResult(result);
    return result;
  };
  wrapper.rawArgs = true;
  return wrapper;
}

/**
 * One instance, built on first use. Everything an expression can call lives in `expression.mathWithTransform`;
 * each function there is replaced by a guarded copy, typed functions as typed functions with the same signatures,
 * so that mathjs still matches callbacks such as `map(A, sqrt)` by their signatures.
 */
async function buildInstance(): Promise<Instance> {
  const { all, create } = await import('mathjs');
  // The type allows a build without the factory list; the full build always has it.
  if (!all) throw new Error('mathjs was loaded without its factory functions.');
  const math = create(all);
  useTypeTests(math);
  const internals = math as unknown as Internals & Record<string, unknown>;
  // Resolve every lazily created function now, so that none is created later with a disabled function as its
  // dependency (help's examples use evaluate, for example).
  for (const key of Object.keys(math)) Reflect.get(internals, key);
  const evaluate = math.evaluate.bind(math) as (expression: string, scope: Map<string, unknown>) => unknown;

  math.import(Object.fromEntries(DISABLED.map((name) => [name, disabled])), { override: true });
  const namespace = internals.expression.mathWithTransform;
  // mathjs keeps `chain` and `config` out of the expression namespace on import. The expression parser still reads
  // the configuration through `config.matrix`, so the replacement carries the current values.
  namespace['chain'] = disabled;
  // Called without options, config only returns a copy and changes nothing.
  namespace['config'] = Object.assign(disabled.bind(undefined), (math.config as () => object)());

  const skip = new Set<string>([...DISABLED, ...DISABLED_IN_NAMESPACE]);
  for (const name of Object.keys(namespace)) {
    const fn = namespace[name];
    if (skip.has(name) || typeof fn !== 'function') continue;
    if (internals.typed.isTypedFunction(fn)) {
      const signatures = Object.fromEntries(
        Object.entries(fn.signatures).map(([signature, implementation]) => [
          signature,
          guarded(name, implementation, signature),
        ]),
      );
      namespace[name] = internals.typed(name, signatures);
    } else if ((fn as RawArgsFunction).rawArgs) {
      namespace[name] = guardedRaw(name, fn as RawArgsFunction, internals);
    } else {
      namespace[name] = guarded(name, fn as AnyFunction);
    }
  }
  return { evaluate, math };
}

function fail(code: 'invalid-expression' | RefusalCode): never {
  throw new ToolError(code, MESSAGES[code], { field: 'expression' });
}

/** Evaluates an expression of mathjs's language with a fresh scope; the result as mathjs formats it. */
export async function evaluateMath(expression: string): Promise<string> {
  instance ??= buildInstance();
  const { evaluate, math } = await instance;
  let outcome;
  try {
    // A Map, never a plain object: no prototype to reach through, and nothing kept from the previous evaluation.
    outcome = withBudget(() => {
      const value = evaluate(expression, new Map());
      checkFinal(value);
      return value;
    });
  } catch {
    // mathjs's own messages quote the expression, so none of them is passed on.
    fail('invalid-expression');
  }
  if (outcome.refusal) fail(outcome.refusal.code);
  let text: string;
  try {
    text = math.format(outcome.value, { precision: 14, lowerExp: -7, upperExp: 15 });
  } catch {
    fail('invalid-expression');
  }
  if (text.length > MAX_TEXT_LENGTH) fail('too-large');
  return text;
}
