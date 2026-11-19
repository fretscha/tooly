import { all, create } from 'mathjs';
import { describe, expect, test } from 'vitest';
import { ALLOWED_FUNCTIONS, evaluateMath, MAX_MATH_ELEMENTS } from './math.ts';

const refusedAs = (code: string) => expect.objectContaining({ code, field: 'expression' }) as unknown;

describe('evaluateMath', () => {
  test.each([
    ['2 + 3 * sqrt(16)', '14'],
    ['1/3', '0.33333333333333'],
    ['0.1 + 0.2', '0.3'],
    ['5 cm to inch', '1.9685039370079 inch'],
    ['2^10', '1024'],
    ['sin(pi/2)', '1'],
    ['a = 4; a * 2', '[8]'],
    ['f(x) = x^2; f(4)', '[16]'],
    ['[1, 2] * 2', '[2, 4]'],
    ['10!', '3628800'],
    ['sqrt(-4)', '2i'],
    ['1e500', 'Infinity'],
  ])('%s = %s', async (expression, result) => {
    expect(await evaluateMath(expression)).toBe(result);
  });

  test.each(['2 +', 'foo(1)', 'undefinedName', 'f(x) = f(x); f(1)', '1 +* 2', 'ones(secretName)'])(
    '%j is an invalid expression',
    async (expression) => {
      await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('invalid-expression'));
    },
  );

  // Parsed by mathjs, then refused by the allowlist before anything runs.
  test.each([
    // The functions mathjs's security page names, and the other parser entry points.
    'import({ a: 1 })',
    'createUnit("foo")',
    'evaluate("1+1")',
    'parse("1")',
    'simplify("x+x")',
    'derivative("x^2", "x")',
    'compile("1")',
    'parser()',
    'chain(1)',
    'resolve("x", {})',
    'reviver("", 1)',
    'config({ number: "BigNumber" })',
    // Arbitrary precision, text, callbacks and randomness are not on the list.
    'bignumber(1)',
    'bigint(2)',
    'fraction(1, 3)',
    'format(1)',
    'string(1)',
    'map([1, 2], f(x) = x)',
    'random()',
    'randomInt(10)',
    'pickRandom([1, 2])',
    'setPowerset([1, 2])',
    'typed("f", {})',
    'help("sqrt")',
    // Syntax outside the allowlist: text, objects, property access and method calls, assignment into a value.
    '"a"',
    '"a".constructor',
    'cos.constructor("return 1")',
    '{ a: 1 }',
    'A = [1]; A[1] = 2',
    'speedOfLight.value',
    'x ?? 1',
    'null',
    // A name of the namespace that is not on the list, as a value or as the name of a user's function.
    'g = evaluate; 1',
    'format(x) = x; 1',
    'toString',
    // Reproductions from the review: each reached a native method that no bound saw.
    'A=[1]; A.resize([1e4, 1e4]); 1',
    'bignumber(1).toFixed(3e8); 1',
    '"abc".repeat(3)',
    '[1,2].valueOf().fill(5)',
    'fraction(2).pow(20).toString()',
    'b = bigint(3)^bigint(20900); A = bigint(ones(10000,1)) * b; multiply(A, b, b); 1',
    'format(ones(100,100), {notation: "fixed", precision: 9999}); 1',
  ])('%j is refused as disabled', async (expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('function-disabled'));
  });

  test('an allowed function given a function as an argument is refused: no callbacks', async () => {
    await expect(evaluateMath('f(a, b) = b - a; sort([3, 1, 2], f)')).rejects.toThrow(refusedAs('function-disabled'));
  });

  test('every name of the mathjs namespace is either on the list or refused', async () => {
    if (!all) throw new Error('mathjs was loaded without its factory functions.');
    const math = create(all);
    const namespace = (math as unknown as { expression: { mathWithTransform: Record<string, unknown> } }).expression
      .mathWithTransform;
    const names = new Set([...Object.keys(math), ...Object.keys(namespace)]);
    const constant = (value: unknown): boolean =>
      typeof value === 'number' || typeof value === 'boolean' || math.isComplex(value) || math.isUnit(value);
    const unexpected: string[] = [];
    for (const name of [...names].sort()) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || ALLOWED_FUNCTIONS.has(name)) continue;
      if (constant(namespace[name] ?? (math as unknown as Record<string, unknown>)[name])) continue;
      const error = await evaluateMath(`${name}(1)`).then(
        () => undefined,
        (e: unknown) => e,
      );
      if ((error as { code?: string } | undefined)?.code !== 'function-disabled') unexpected.push(name);
    }
    expect(unexpected).toEqual([]);
    for (const name of ALLOWED_FUNCTIONS) expect(typeof namespace[name], name).toBe('function');
  });

  test.each([
    '1:1e8',
    '1:0.001:1e3',
    'range(0, 1e8)',
    'ones(3000, 3000)',
    'zeros(1e5, 1e5)',
    'identity(1e4)',
    'resize([1], [1e4, 1e4])',
    'diag(ones(200))',
    'kron(ones(100, 100), ones(100, 100))',
    'ones(100, 100, 100)',
    'concat(ones(100, 90), ones(100, 90))',
  ])('%j is too large', async (expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('too-large'));
  });

  test.each([
    ['a range with includeEnd', 'range(0, 1e8, false)'],
    ['a size given as a matrix', 'zeros([1e5, 1e5])'],
    ['an outer product', 'ones(10000, 1) * ones(1, 10000)'],
    ['a broadcast sum', 'ones(10000, 1) + ones(1, 10000)'],
    ['a broadcast comparison', 'ones(10000, 1) == ones(1, 10000)'],
    ['a broadcast short-circuit operator', 'ones(10000, 1) and ones(1, 10000)'],
    ['an index far outside a matrix', 'A = [1]; A[10000, 10000]'],
    ['a matrix literal of two full ranges', '[1:10000, 1:10000]'],
    ['a huge binomial coefficient', 'combinations(1e15, 1e7)'],
    ['a huge number of permutations', 'permutations(1e15)'],
    ['a result text above 10,000 characters', 'ones(1, 5000)'],
    // The same matrix named again and again: each mention is written out in the result.
    ['a matrix repeated in the result', `S = ones(1, 1000)\n${'S\n'.repeat(30)}`],
  ])('%s is too large', async (_name, expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('too-large'));
  });

  // Each step stays under the per-matrix cap, so only the budget for the whole evaluation stops these.
  test.each([
    [
      'a thousand full-size matrices built by recursion',
      'f(n) = n > 0 ? sum(ones(100, 100) + n) + f(n - 1) : 0; f(1000)',
    ],
    ['recursion that keeps a full matrix per call', 'f(n) = n > 0 ? ones(100, 100) + f(n - 1) : 0; size(f(5000))'],
  ])('%s exceed the evaluation budget', async (_name, expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('too-large'));
  });

  test.each([
    ['a range at the cap', 'size(1:10000)', '[10000]'],
    ['a matrix at the cap', 'size(ones(100, 100))', '[100, 100]'],
    ['an inner product of vectors at the cap', 'ones(1, 10000) * ones(10000, 1)', '[[10000]]'],
    ['the last element of a matrix at the cap', 'A = ones(1, 10000); A[1, 10000]', '[1]'],
    ['a range of an index', 'A = 1:10; A[2:4]', '[[2, 3, 4]]'],
    ['the end of a matrix', 'A = [1, 2, 3]; A[end]', '[3]'],
    ['a user function shadowing an allowed name', 'sqrt(x) = x + 1; sqrt(4)', '[5]'],
    ['a variable shadowing a constant', 'pi = 3; pi * 2', '[6]'],
    ['an allowed function as a value', 'g = sqrt; g(16)', '[4]'],
    ['a short-circuit and that never evaluates its right side', 'false and undefinedName', 'false'],
    ['a short-circuit or that never evaluates its right side', 'true or undefinedName', 'true'],
    ['an element-wise and', '[1, 2] and [1, 0]', '[true, false]'],
    ['a conditional', 'x = 3; x > 2 ? 1 : 0', '[1]'],
    ['a chained comparison', '1 < 2 < 3', 'true'],
    ['a binomial coefficient', 'combinations(10, 3)', '120'],
    ['a determinant', 'det([1, 2; 3, 4])', '-2'],
    ['a sort without a callback', 'sort([3, 1, 2])', '[1, 2, 3]'],
    ['a complex power', '(1 + 2i)^2', '-3 + 4i'],
    ['a unit calculation', '2 m * 3 m', '6 m^2'],
    ['a physical constant', 'speedOfLight to km/s', '299792.458 km / s'],
    ['several results with fourteen digits each', 'a = 4; a / 3', '[1.3333333333333]'],
    ['a user function as a result, by its signature', 'f(x) = x^2; f', '[f(x)]'],
  ])('%s is accepted', async (_name, expression, result) => {
    expect(await evaluateMath(expression)).toBe(result);
  });

  test('the cap is the documented number', () => {
    expect(MAX_MATH_ELEMENTS).toBe(10_000);
  });

  test('messages never quote the expression', async () => {
    for (const expression of [
      'secretName + 1',
      'import("secretName")',
      'ones(secretName)',
      'secretName:1e8',
      '"secretName" +',
    ])
      await expect(evaluateMath(expression)).rejects.toThrow(
        expect.objectContaining({ message: expect.not.stringContaining('secretName') as unknown }),
      );
  });

  test('one evaluation does not leak into the next', async () => {
    await evaluateMath('a = 41');
    await expect(evaluateMath('a + 1')).rejects.toThrow(refusedAs('invalid-expression'));
  });

  test('a refused evaluation does not leave its budget to the next', async () => {
    await expect(evaluateMath('f(n) = n > 0 ? sum(ones(100, 100) + n) + f(n - 1) : 0; f(1000)')).rejects.toThrow(
      refusedAs('too-large'),
    );
    expect(await evaluateMath('size(ones(100, 100) + 1)')).toBe('[100, 100]');
  });
});
