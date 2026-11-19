import { all, create } from 'mathjs';
import { describe, expect, test } from 'vitest';
import { ALLOWED_FUNCTIONS, assertScalarResult, evaluateMath } from './math.ts';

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
    ['10!', '3628800'],
    ['sqrt(-4)', '2i'],
    ['1e500', 'Infinity'],
  ])('%s = %s', async (expression, result) => {
    expect(await evaluateMath(expression)).toBe(result);
  });

  test.each([
    '2 +',
    'foo(1)',
    'undefinedName',
    'f(x) = f(x); f(1)',
    '1 +* 2',
    // mathjs's grammar has no call of a call's result, so this never parses.
    'cos.constructor("return 1")()',
    'secretName(1)',
  ])('%j is an invalid expression', async (expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('invalid-expression'));
  });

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
    // Arbitrary precision, text, callbacks, randomness and collections are not on the list.
    'bignumber(1)',
    'bigint(2)',
    'fraction(1, 3)',
    'format(1)',
    'string(1)',
    'map([1, 2], f(x) = x)',
    'random()',
    'randomInt(10)',
    'typed("f", {})',
    'help("sqrt")',
    'ones(2)',
    'size(1)',
    'mode(1, 2, 2)',
    'xgcd(8, 12)',
    'cbrt(8, true)',
    'stirlingS2(5, 2)',
    'bernoulli(4)',
    // Syntax outside the allowlist: text, objects, collections, property access and method calls.
    '"a"',
    '"a".constructor',
    'cos.constructor("return 1")',
    '{ a: 1 }',
    '[1, 2] * 2',
    '1:3',
    'x = 2; x[1]',
    'speedOfLight.value',
    'x ?? 1',
    'null',
    // A name of the namespace that is not on the list, or an allowed function used as a value.
    'g = evaluate; 1',
    'format(x) = x; 1',
    'toString',
    'g = sqrt; g(16)',
    // What the size checks of the earlier designs tried to bound: now each is refused as syntax or by name.
    '1:1e8',
    '1:0.001:1e3',
    'range(0, 1e8)',
    'ones(3000, 3000)',
    'zeros(1e5, 1e5)',
    'identity(1e4)',
    'random([200, 200])',
    'resize([1], [1e4, 1e4])',
    'diag(ones(200))',
    'kron(ones(100, 100), ones(100, 100))',
    'ones(100, 100, 100)',
    'concat(ones(100, 90), ones(100, 90))',
    // Reproductions from the reviews: each killed a 256 MB worker (or the whole process) under an earlier design.
    'A=[1]; A.resize([1e4, 1e4]); 1',
    'bignumber(1).toFixed(3e8); 1',
    '"abc".repeat(3)',
    '[1,2].valueOf().fill(5)',
    'fraction(2).pow(20).toString()',
    'b = bigint(3)^bigint(20900); A = bigint(ones(10000,1)) * b; multiply(A, b, b); 1',
    'format(ones(100,100), {notation: "fixed", precision: 9999}); 1',
    'ones(1e8, 0); 1',
    'zeros(1e8, 0); 1',
    'resize([1], [1e8, 0]); 1',
    'nthRoots(1, 1e8); 1',
    'A=ones(1,1); B=A[ones(5000), ones(5000)]; 1',
    'B=resize([1], [100,100], ones(100,100)); C=-B; 1',
    'quantileSeq([1,2], 4e9); 1',
    `A=ones(100,100); concat(${'A,'.repeat(480)}A); 1`,
  ])('%j is refused as disabled', async (expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('function-disabled'));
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
    'g(x) = x; sum(g)',
    'g(x) = x; prod(g)',
    'g(x) = x; max(g)',
    'g(x) = x; sum(1, g)',
    'g(x) = x; clone(g)',
    'g(x) = x; h = sum(g); 1',
  ])('%j passes a function to an allowed function and is refused as disabled', async (expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('function-disabled'));
  });

  // mathjs appends the factors of both operands when it multiplies or divides units, without merging them, so each
  // doubling doubles the unit's size. Every form of multiplication goes through the same cap.
  test.each([
    ['a unit squared again and again in a recursion', 'f(n, u) = n > 0 ? f(n - 1, u * u) : 1; f(20, cm)'],
    ['two units squared again and again', 'f(n, u) = n > 0 ? f(n - 1, u * u) : 1; f(19, cm inch)'],
    ['a unit divided by itself again and again', 'f(n, u) = n > 0 ? f(n - 1, u / u) : 1; f(21, cm)'],
    ['a unit cubed again and again', 'f(n, u) = n > 0 ? f(n - 1, u * u * u) : 1; f(13, cm)'],
    ['a grown unit as the result', 'f(n, u) = n > 0 ? f(n - 1, u * u) : u; f(19, cm)'],
    ['a unit squared in statements, without a user function', `x = cm; ${'x = x * x; '.repeat(26)}1`],
    ['six squarings: 64 factors', `x = cm; ${'x = x * x; '.repeat(6)}1`],
    ['element-wise squaring', `x = cm; ${'x = x .* x; '.repeat(6)}1`],
    ['implicit multiplication', `x = cm; ${'x = x x; '.repeat(6)}1`],
    ['a product of 40 units', `prod(${Array.from({ length: 40 }, () => 'cm').join(', ')})`],
  ])('%s is too large', async (_name, expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('too-large'));
  });

  test.each([
    // A unit with many factors, named again and again: each mention is written out in the result.
    ['a long result text', `x = pi cm inch ft yd mi\n${'x\n'.repeat(480)}`],
    // Each call is cheap, but the evaluation may make at most a fixed number of calls.
    ['an exponential recursion', 'f(n) = n > 0 ? f(n - 1) + f(n - 1) : 1; f(40)'],
  ])('%s is too large', async (_name, expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('too-large'));
  });

  test.each([
    ['a user function shadowing an allowed name', 'sqrt(x) = x + 1; sqrt(4)', '[5]'],
    ['a variable shadowing a constant', 'pi = 3; pi * 2', '[6]'],
    ['a user function passed to a user function', 'f(x) = x^2; g(h) = h(3); g(f)', '[9]'],
    ['a short-circuit and that never evaluates its right side', 'false and undefinedName', 'false'],
    ['a short-circuit or that never evaluates its right side', 'true or undefinedName', 'true'],
    ['a conditional', 'x = 3; x > 2 ? 1 : 0', '[1]'],
    ['a chained comparison', '1 < 2 < 3', 'true'],
    ['a binomial coefficient', 'combinations(10, 3)', '120'],
    ['a variadic maximum', 'max(1, 5, 3)', '5'],
    ['a variadic mean', 'mean(1, 2, 3)', '2'],
    ['a standard deviation of arguments', 'std(1, 2, 3)', '1'],
    ['a complex power', '(1 + 2i)^2', '-3 + 4i'],
    ['a unit calculation', '2 m * 3 m', '6 m^2'],
    ['minutes written out', '90 minute to hour', '1.5 hour'],
    ['seconds as s', '2 minute to s', '120 s'],
    ['a physical constant', 'speedOfLight to km/s', '299792.458 km / s'],
    ['a primality test', 'isPrime(97)', 'true'],
    ['several results with fourteen digits each', 'a = 4; a / 3', '[1.3333333333333]'],
    ['a user function as a result, by its signature', 'f(x) = x^2; f', '[f(x)]'],
    ['a force from mass and acceleration', '2 kg * 9.81 m/s^2 to N', '19.62 N'],
    ['a compound unit, simplified by mathjs', '1 kg m^2 / (s^3 A)', '1 V'],
    ['a unit of 32 factors, the cap', `x = cm; ${'x = x * x; '.repeat(5)}1`, '[1]'],
  ])('%s is accepted', async (_name, expression, result) => {
    expect(await evaluateMath(expression)).toBe(result);
  });

  test('messages never quote the expression', async () => {
    for (const expression of [
      'secretName + 1',
      'import("secretName")',
      'ones(secretName)',
      'secretName(1)',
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
    await expect(evaluateMath('f(n) = n > 0 ? f(n - 1) + f(n - 1) : 1; f(40)')).rejects.toThrow(refusedAs('too-large'));
    expect(await evaluateMath('f(n) = n > 0 ? f(n - 1) + f(n - 1) : 1; f(10)')).toBe('[1024]');
  });
});

describe('assertScalarResult', () => {
  if (!all) throw new Error('mathjs was loaded without its factory functions.');
  const math = create(all);

  test.each([
    ['a number', 1],
    ['a boolean', true],
    ['a complex number', math.complex(1, 2)],
    ['a unit', math.unit(5, 'cm')],
    ['several results', math.evaluate('1; 2 cm\n3')],
    ['a user function', math.evaluate('f(x) = x')],
  ])('accepts %s', (_name, value) => {
    expect(() => {
      assertScalarResult(math, value);
    }).not.toThrow();
  });

  // The allowlist should make these impossible; if one ever comes out, the tool fails closed as an internal error.
  test.each([
    ['a matrix', math.matrix([1])],
    ['an array', [1]],
    ['a text', 'a'],
    ['a BigNumber', math.bignumber(1)],
    ['a mathjs function', math.evaluate('sqrt')],
    ['a matrix among several results', math.evaluate('1\n[1]')],
  ])('refuses %s as an internal error, not as a fault of the expression', (_name, value) => {
    expect(() => {
      assertScalarResult(math, value);
    }).toThrow('The math evaluator produced a value outside the allowed kinds.');
  });
});
