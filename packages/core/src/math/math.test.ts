import { describe, expect, test } from 'vitest';
import { evaluateMath, MAX_MATH_ELEMENTS } from './math.ts';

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

  test.each([
    '2 +',
    'foo(1)',
    'undefinedName',
    'f(x) = f(x); f(1)',
    '1 +* 2',
    'cos.constructor("return 1")()',
    '"a".constructor',
  ])('%j is an invalid expression', async (expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(
      expect.objectContaining({ code: 'invalid-expression', field: 'expression' }),
    );
  });

  test.each([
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
    // Beyond the security page: config changes the shared instance for every later evaluation, and these parse a
    // string into an expression tree like simplify does.
    'config({ number: "BigNumber" })',
    'simplifyCore("x + 0")',
    'simplifyConstant("1 + 1")',
    'rationalize("x + x")',
    'symbolicEqual("x", "x")',
    'leafCount("x + 1")',
  ])('%j is disabled', async (expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(
      expect.objectContaining({ code: 'function-disabled', field: 'expression' }),
    );
  });

  test('a disabled function cannot be reached as a value either', async () => {
    await expect(evaluateMath('g = evaluate; g("1 + 1")')).rejects.toThrow(
      expect.objectContaining({ code: 'function-disabled' }),
    );
    await expect(evaluateMath('map([1], parse)')).rejects.toThrow(
      expect.objectContaining({ code: 'function-disabled' }),
    );
  });

  test.each([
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
  ])('%j is too large', async (expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(
      expect.objectContaining({ code: 'too-large', field: 'expression' }),
    );
  });

  // Every other way found to build something large from a short expression, each refused before it allocates.
  test.each([
    ['a range given as text', 'range("1:100000000")'],
    ['a size given as a matrix', 'zeros([1e5, 1e5])'],
    ['random integers', 'randomInt([200, 200], 10)'],
    ['a matrix built by a function', 'matrixFromFunction([1e4, 1e4], f(i) = 1)'],
    ['an outer product', 'ones(10000, 1) * ones(1, 10000)'],
    ['a broadcast sum', 'ones(10000, 1) + ones(1, 10000)'],
    ['a broadcast comparison', 'ones(10000, 1) == ones(1, 10000)'],
    ['an assignment far outside a matrix', 'A = [1]; A[10000, 10000] = 1'],
    ['a subset replacement far outside a matrix', 'subset([1], index(10000, 10000), 1)'],
    ['a power set', 'setPowerset(1:30)'],
    ['a Cartesian product', 'setCartesian(1:1000, 1:1000)'],
    ['many random picks', 'pickRandom([1, 2], 1e8)'],
    ['a frequency response with many points', 'freqz([1], [1], 1e8)'],
    ['a huge bigint power', 'bigint(2)^bigint(100000000)'],
    ['a huge bigint shift', 'bigint(1) << bigint(1000000000)'],
    ['a bigint power just past the digit cap', 'bigint(3)^bigint(21000)'],
    ['a huge fraction power', 'fraction(2)^1e9'],
    ['a huge Stirling number table', 'stirlingS2(5000, 2500)'],
    ['a huge Bell number table', 'bellNumbers(bignumber(1000))'],
    ['a huge Bernoulli number table', 'bernoulli(1e7)'],
    ['a BigNumber written with a billion digits', 'format(bignumber(1), 1e9)'],
    ['a BigNumber written in fixed notation', 'format(bignumber("1e1000000000"), { notation: "fixed" })'],
    ['a text doubled again and again', `s = "abcdefgh"; ${'s = concat(s, s); '.repeat(20)}size(s)`],
    ['a result text above 10,000 characters', 'ones(1, 5000)'],
    ['a range with includeEnd', 'range(0, 1e8, false)'],
    ['a sparse matrix of ones', 'ones(1e5, 1e5, "sparse")'],
    ['random picks given as options', 'pickRandom([1, 2], { number: 1e8 })'],
    ['a broadcast map', 'map(ones(10000, 1), ones(1, 10000), f(a, b) = a)'],
    ['a broadcast short-circuit operator', 'ones(10000, 1) and ones(1, 10000)'],
    ['a BigNumber with more than 10,000 digits', 'bignumber(9)^bignumber(9)^bignumber(9)'],
    ['an integer algorithm on a huge BigNumber', 'xgcd(bignumber("1e100000000"), bignumber(7))'],
    ['a huge BigNumber factorial', 'factorial(bignumber(1e6))'],
    ['a huge BigNumber gamma', 'gamma(bignumber(1e10))'],
    ['a huge binomial coefficient', 'combinations(bignumber(1e8), bignumber(5e7))'],
    ['a huge number of permutations', 'permutations(1e15)'],
    ['a Bernoulli number as a huge fraction', 'bernoulli(bigint(1000))'],
    ['a Bernoulli number as a huge BigNumber', 'bernoulli(bignumber(5000))'],
    ['an ODE whose steps would not fit the budget', 'solveODE(f(t, y) = y, [0, 1], ones(2000))'],
    ['an ODE allowed too many steps', 'solveODE(f(t, y) = y, [0, 1], 1, { maxIter: 1e9 })'],
    ['a print with many placeholders', `print("${'$a'.repeat(100)}", { a: 1:30 })`],
    ['a format callback writing too much', 'format(ones(100, 100), f(x) = "y")'],
    ['a format precision above the text limit', 'format(pi, 1e9)'],
    [
      'many long BigNumbers in fixed notation',
      'A = bignumber(ones(100, 100)) * bignumber("1e9999"); format(A, { notation: "fixed" })',
    ],
    ['a BigNumber in binary with more than 10,000 digits', 'bin(bignumber("1e9999"))'],
  ])('%s is too large', async (_name, expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(
      expect.objectContaining({ code: 'too-large', field: 'expression' }),
    );
  });

  // Each step stays under the per-matrix cap, so only the budget for the whole evaluation stops these.
  test.each([
    [
      'ten thousand texts of ten thousand characters',
      `s = "${'x'.repeat(100)}"; ${'s = concat(s, s); '.repeat(6)}t = concat(s, "x"); map(1:10000, f(i) = concat(t, "y"))`,
    ],
    ['recursion that keeps a full matrix per call', 'f(n) = n > 0 ? ones(100, 100) + f(n - 1) : 0; size(f(5000))'],
    ['a thousand full-size matrices built in a loop', 'size(map(1:1000, f(i) = sum(ones(100, 100) + i)))'],
  ])('%s exceed the evaluation budget', async (_name, expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(
      expect.objectContaining({ code: 'too-large', field: 'expression' }),
    );
  });

  test.each([
    ['a range at the cap', 'size(1:10000)', '[10000]'],
    ['a matrix at the cap', 'size(ones(100, 100))', '[100, 100]'],
    ['an inner product of vectors at the cap', 'ones(1, 10000) * ones(10000, 1)', '[[10000]]'],
    ['the last element of a matrix at the cap', 'A = ones(1, 10000); A[1, 10000]', '[1]'],
    ['an assignment inside a matrix at the cap', 'A = zeros(100, 100); A[100, 100] = 7; sum(A)', '[7]'],
    ['a power set of ten elements', 'size(setPowerset(1:10))[1]', '1024'],
    ['a big but bounded integer', 'mod(bigint(2)^bigint(1000), bigint(7))', '2'],
    ['a bigint power at the digit cap', 'bigint(2)^bigint(33000) > bigint(0)', 'true'],
    ['a bigint shift at the digit cap', 'bigint(1) << bigint(33000) > bigint(0)', 'true'],
    ['a big binomial coefficient', 'combinations(bignumber(100), bignumber(50))', '1.0089134454556e+29'],
    ['a Bernoulli number as a fraction', 'bernoulli(bigint(10))', '5/66'],
    ['a BigNumber factorial', 'factorial(bignumber(100))', '9.3326215443944e+157'],
    ['an ODE with the default number of steps', 'size(solveODE(f(t, y) = -y, [0, 1], 1).t)[1] > 1', 'true'],
    ['a short print', 'print("x = $x", { x: 2 })', '"x = 2"'],
    ['a map over two matrices of one shape', 'map([1, 2], [3, 4], f(a, b) = a + b)', '[4, 6]'],
    ['an element-wise and', '[1, 2] and [1, 0]', '[true, false]'],
    ['a short-circuit and that never evaluates its right side', 'false and undefinedName', 'false'],
    ['a short-circuit or that never evaluates its right side', 'true or undefinedName', 'true'],
    ['a nullish default', 'null ?? 3', '3'],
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
      'concat("secretName", 1:1e8)',
      '"secretName" +',
    ])
      await expect(evaluateMath(expression)).rejects.toThrow(
        expect.objectContaining({ message: expect.not.stringContaining('secretName') as unknown }),
      );
  });

  test('one evaluation does not leak into the next', async () => {
    await evaluateMath('a = 41');
    await expect(evaluateMath('a + 1')).rejects.toThrow(expect.objectContaining({ code: 'invalid-expression' }));
  });

  test('a refused evaluation does not leave its budget to the next', async () => {
    await expect(evaluateMath('size(map(1:1000, f(i) = sum(ones(100, 100) + i)))')).rejects.toThrow(
      expect.objectContaining({ code: 'too-large' }),
    );
    expect(await evaluateMath('size(ones(100, 100) + 1)')).toBe('[100, 100]');
  });
});
