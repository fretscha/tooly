import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { all, create } from 'mathjs';
import { describe, expect, test } from 'vitest';
import { ALLOWED_FUNCTIONS, assertScalarResult, evaluateMath } from './math.ts';

const refusedAs = (code: string) => expect.objectContaining({ code, field: 'expression' }) as unknown;

/** Statements that leave a unit of 32 factors, the most a unit may have, in `x`. */
// The recursion that runs into the call limit takes close to 3 s on a fast machine and passed the default 5 s on a
// loaded CI runner. The limit itself is what is tested, not how long reaching it takes.
const SLOW_REFUSAL_MS = 30_000;
const CAPPED = `x = cm; ${'x = x * x; '.repeat(5)}`;
const CHAIN_OF_21 =
  '2 m * 3 kg * 1 s * 2 A * 1 K * 1 mol * 1 m * 1 kg * 1 s * 1 A * 1 K * 1 mol * 1 m * 1 kg * 1 s * 1 A * 1 K * 1 mol' +
  ' * 1 kg * 1 s * 1 A';
/** The reviewer's reproduction: functions made inside a recursion capture its arguments and are handed on. */
const CLOSURES = `f(n,h,i,j,l,m,o,p,q,r,s)=n>0?f(n-1${',(g(y)=h)'.repeat(10)}):h;k(h)=f(68${',h'.repeat(10)});x=1;${`x=${'k('.repeat(20)}x${')'.repeat(20)};`.repeat(6)}1`;
/** The reviewer's reproduction: 30 parameters, each handed down as a new unit of 32 factors, 3,000 calls deep. */
const names = Array.from({ length: 30 }, (_, i) => `a${String(i)}`);
const MANY_PARAMETERS = `${CAPPED}f(n, ${names.join(', ')}) = n > 0 ? f(n - 1, ${names.map((name) => `${name} * 1`).join(', ')}) : 1; f(3000, ${names.map(() => 'x').join(', ')})`;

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
    '1 +* 2',
    // mathjs's grammar has no call of a call's result, so this never parses.
    'cos.constructor("return 1")()',
    'secretName(1)',
    // The short-circuit functions take two operands; mathjs alone would ignore a third without evaluating it.
    'and(1, 2, 3)',
    'g(x) = x; or(1, 2, g)',
    'bitAnd(1, 2, 3)',
    'g(x) = x; bitOr(1, 2, g)',
    'and(1)',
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
    // A variadic product is refused from the factors of its arguments, before mathjs builds it.
    ['a variadic product of three capped units', `${CAPPED}prod(x, x, x)`],
    ['a variadic multiply of three capped units', `${CAPPED}multiply(x, x, x)`],
    ['a product of as many capped units as fit', `${CAPPED}prod(${Array.from({ length: 460 }, () => 'x').join(',')})`],
    [
      'a product of two units of 17 factors',
      `x = cm^17; y = ${Array.from({ length: 17 }, () => 'cm').join('*')}; x*y*y`,
    ],
  ])('%s is too large', async (_name, expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('too-large'));
  });

  test.each([
    // A unit with many factors, named again and again: each mention is written out in the result.
    ['a long result text', `x = pi cm inch ft yd mi\n${'x\n'.repeat(480)}`],
    // Each call is cheap, but the evaluation may make at most a fixed number of calls.
    ['an exponential recursion', 'f(n) = n > 0 ? f(n - 1) + f(n - 1) : 1; f(40)'],
    // 2^12 leaves, each making one unit of 32 factors that is dropped at once: 131,072 factors, above the 100,000 an
    // evaluation may produce, though never more than a few are alive.
    ['units made and dropped in a recursion', `${CAPPED}g(n) = n > 0 ? g(n - 1) + g(n - 1) : isZero(x * 1); g(12)`],
  ])(
    '%s is too large',
    async (_name, expression) => {
      await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('too-large'));
    },
    SLOW_REFUSAL_MS,
  );

  test.each([
    ['a user function shadowing an allowed name', 'sqrt(x) = x + 1; sqrt(4)', '[5]'],
    ['a variable shadowing a constant', 'pi = 3; pi * 2', '[6]'],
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
    ['a photon energy from two constants', 'planckConstant * speedOfLight / (500 nm) to eV', '2.4796840754551 eV'],
    ['a current from energy, voltage and time', '1 kWh / (230 V) / (2 h) to A', '2.1739130434783 A'],
    ['a chain of 21 unit factors', CHAIN_OF_21, '12 kg^4 m^3 s^4 A^4 K^3 mol^3'],
    ['a variadic product of units within the cap', 'prod(2 m, 3 m, 4 m)', '24 m^3'],
    // 2^11 leaves of 32 factors each: 65,536 factors, within the budget.
    [
      'units made and dropped within the budget',
      `${CAPPED}g(n) = n > 0 ? g(n - 1) + g(n - 1) : isZero(x * 1); g(11)`,
      '[2048]',
    ],
    ['a user function as the only result', 'f(x) = x^2', 'f(x)'],
    ['a user function calling another by name', 'f(x) = x^2; g(x) = f(x) + 1; g(3)', '[10]'],
    ['user functions on lines of their own', 'f(x) = x^2\ng(x) = f(x) + 1\ng(3)', '[f(x), g(x), 10]'],
    ['a user function named as a statement by a conditional', 'g(x) = x; true ? g : 1', '[g(x)]'],
    ['an assignment inside a user function', 'f(n) = (x = n + 1); f(3); x', '[4]'],
    ['bitwise operators', '(12 & 10) + (12 | 3)', '23'],
    ['the named forms of the short-circuit functions', 'and(1, 0) + or(0, 2) + bitAnd(12, 10) + bitOr(12, 3)', '24'],
    // A short-circuit never evaluates the operand it skips, so that operand has no value to refuse.
    ['a function in an operand that a short-circuit skips', 'g(x) = x; or(1, g)', '[true]'],
  ])('%s is accepted', async (_name, expression, result) => {
    expect(await evaluateMath(expression)).toBe(result);
  });

  // A user function is defined by a statement of its own and called by its name; it is never a value. As a value
  // it could capture the arguments of the call that made it and keep every finished call alive.
  test.each([
    ['a definition inside a function body', 'f(x) = (g(y) = x); 1'],
    ['a definition inside a function body, without brackets', 'f(x) = g(y) = x; 1'],
    ['a definition among the arguments of a call', 'h(a) = 1; h(g(y) = y)'],
    ['a definition among the arguments of an allowed function', 'abs(g(y) = y)'],
    ['a definition inside a conditional', 'true ? (g(y) = y) : 1'],
    ['a definition in brackets', '(g(y) = y)'],
    ['a definition in brackets as a statement', '1; (g(y) = y); 2'],
    ['a definition as the value of an assignment', 'h = (g(y) = y)'],
    ['a definition as an operand', '1 + (g(y) = y)'],
    ['a user function passed to a user function', 'g(x) = x; f(h) = h(1); f(g)'],
    ['a user function passed to a user function that ignores it', 'g(x) = x; f(h) = 1; f(g)'],
    ['a user function passed to itself', 'f(h, n) = n > 0 ? h(h, n - 1) : 0; f(f, 3)'],
    ['a user function assigned to another name', 'g(x) = x; h = g; h(1)'],
    ['a user function assigned through a chain', 'g(x) = x; a = (b = g); 1'],
    ['a user function assigned inside a function body', 'g(x) = x; f(n) = (h = g); f(1)'],
    ['a user function returned from a conditional', 'g(x) = x; f(n) = n > 0 ? g : 1; f(1)'],
    ['a user function returned by name', 'g(x) = x; f(n) = g; f(1)'],
    ['an allowed function passed to a user function', 'f(h) = h(4); f(sqrt)'],
    ["the reviewer's closure chain", CLOSURES],
  ])('%s is refused as disabled', async (_name, expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('function-disabled'));
  });

  // The four functions mathjs calls with unevaluated operands are checked like every other allowed function.
  test.each([
    'g(x) = x; bitAnd(g)',
    'g(x) = x; bitAnd(g, 1)',
    'g(x) = x; bitOr(g, 1)',
    'g(x) = x; bitOr(2, g)',
    'g(x) = x; and(g, 1)',
    'g(x) = x; and(1, g)',
    'g(x) = x; or(0, g)',
    'g(x) = x; g & 1',
    'g(x) = x; 2 | g',
    'g(x) = x; 1 and g',
    'g(x) = x; g or 1',
  ])('%j gives a function to a short-circuit function and is refused as disabled', async (expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('function-disabled'));
  });

  // Levels of nesting open at once, at most 4,000 (MAX_DEPTH in bounds.ts). A leaf weighs 1 and any other node 4
  // plus 1 per operand (four times that for `and`, `or`, `&`, `|`); a call of a user function opens 14, 1 per
  // parameter and its body's heaviest path. `f(n) = n > 0 ? f(n - 1) : 0` weighs 7 (?:) + 6 (call) + 6 (-) + 1 (n)
  // + 1 parameter + 14 = 35, and `…; f(N)` itself 6 (block) + 6 (call) + 1 (N) = 13, so f may be N + 1 = 113 calls
  // deep: 13 + 35 * 113 = 3,968.
  describe('nesting', () => {
    test.each([
      ['a recursion', 'f(n) = n > 0 ? f(n - 1) : 0; f(N)', 112],
      // The block has one statement more (14 levels); each of the two functions weighs 35.
      ['a mutual recursion', 'a(n) = n > 0 ? b(n - 1) : 0; b(n) = n > 0 ? a(n - 1) : 0; a(N)', 112],
      // 37 a call (a call with two arguments, two parameters) on top of 14.
      ['a recursion with two parameters', 'f(a, n) = n > 0 ? f(a, n - 1) : 0; f(1, N)', 106],
      // The first definition is replaced; the recursion runs through the second only.
      ['a function defined a second time', 'f(n) = 1; f(n) = n > 0 ? f(n - 1) : 0; f(N)', 112],
      // 41 a call on top of 19, and f(1) is the last call: 19 + 41 * 97 = 3,996.
      ['a recursive factorial', 'f(n) = n > 1 ? n * f(n - 1) : 1; f(N) > 0', 97],
    ])('%s is accepted at the cap and too deep one call further', async (_name, expression, deepest) => {
      const at = (n: number): Promise<string> => evaluateMath(expression.replace('N', String(n)));
      await expect(at(deepest)).resolves.toMatch(/^\[(0|true)\]$/);
      await expect(at(deepest + 1)).rejects.toThrow(refusedAs('too-deep'));
    });

    test.each([
      ['a recursion without an end', 'f(x) = f(x); f(1)'],
      ['a recursion far beyond any stack', 'f(n) = n > 0 ? f(n - 1) : 0; f(1e9)'],
      ['a mutual recursion without an end', 'a(x) = b(x); b(x) = a(x); a(1)'],
      // Bodies that nest deeply open many levels a call: without the cap these overflowed the stack after 7 to 28
      // calls in Node's main thread and after three times as many in a server thread.
      ['a recursion through 200 factorials', `f(n) = n > 0 ? f(n - 1)${'!'.repeat(200)} : 0; f(4)`],
      ['a recursion through 200 negations', `f(n) = n > 0 ? ${'not '.repeat(200)}f(n - 1) : 0; f(4)`],
      ['a recursion through 100 short-circuits', `f(n) = n > 0 ? f(n - 1)${' & 1'.repeat(100)} : 0; f(2)`],
      ['a recursion with 30 parameters, 3,000 calls deep', MANY_PARAMETERS],
      // A short-circuit's operand weighs four times its plain weight, because mathjs compiles it inside the call:
      // 24 + 4 * (5 for the brackets + 5 * 197 + 1) = 3,988 for the body, which with the call's 15 and the
      // statements' 13 is 4,016.
      ['a short-circuit over an operand of 197 levels', `h(x) = 1 and (x${'!'.repeat(197)}); h(0)`],
      // The reviewer's shape: the operand is compiled at the bottom of a recursion.
      [
        'a recursion that ends in a short-circuit over an operand of 235 levels',
        `h(x) = 1 and (x${'!'.repeat(235)}); g(n) = n > 0 ? g(n - 1) : h(0); g(78)`,
      ],
      // 167 short-circuits weigh 167 * 24 + 1 = 4,009.
      ['a chain of 167 short-circuits', `1${' & 1'.repeat(167)}`],
      // Levels of the tree, at most 250 (MAX_TREE_LEVELS in math.ts).
      ['a tree of 251 levels: negations', `${'-'.repeat(250)}1`],
      ['a tree of 251 levels: a sum', `1${' + 1'.repeat(250)}`],
      ['a tree of 251 levels in a function body that is never called', `f(x) = x${'!'.repeat(249)}; 1`],
      // Open brackets, at most 24 (MAX_OPEN_BRACKETS in math.ts), counted in the text before it is parsed.
      ['25 open round brackets', `${'('.repeat(25)}1${')'.repeat(25)}`],
      ['25 open square brackets', `${'['.repeat(25)}1${']'.repeat(25)}`],
      ['25 open curly brackets', `${'{a:'.repeat(25)}1${'}'.repeat(25)}`],
      ['499 open brackets', `${'('.repeat(499)}1${')'.repeat(499)}`],
      ['25 open brackets that are never closed', `${'('.repeat(25)}1`],
      ['25 nested calls', `${'abs('.repeat(25)}1${')'.repeat(25)}`],
    ])('%s is too deep', async (_name, expression) => {
      await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('too-deep'));
    });

    test.each([
      ['24 open brackets', `${'('.repeat(24)}1${')'.repeat(24)}`, '1'],
      // 24 + 4 * (5 + 5 * 196 + 1) = 3,968 for the body, 3,996 with the call and the statements.
      ['a short-circuit over an operand of 196 levels', `h(x) = 0 and (x${'!'.repeat(196)}); h(0)`, '[false]'],
      ['24 nested calls', `${'abs('.repeat(24)}-1${')'.repeat(24)}`, '1'],
      ['brackets opened 300 times, never more than one at a time', `0${' + (1)'.repeat(160)}`, '160'],
      ['a tree of 250 levels: negations', `${'-'.repeat(249)}1`, '-1'],
      ['a tree of 250 levels: a sum', `1${' + 1'.repeat(249)}`, '250'],
      // 166 short-circuits weigh 166 * 24 + 1 = 3,985.
      ['a chain of 166 short-circuits', `1${' & 1'.repeat(166)}`, '1'],
      ['a sum of 330 arguments', `sum(${Array.from({ length: 330 }, () => '1').join(',')})`, '330'],
      ['160 statements', `x = 1; ${'x = x + 1; '.repeat(160)}x`, '[161]'],
    ])('%s is accepted', async (_name, expression, result) => {
      expect(await evaluateMath(expression)).toBe(result);
    });

    test('a refused evaluation does not leave its open levels to the next', async () => {
      await expect(evaluateMath('f(n) = n > 0 ? f(n - 1) : 0; f(113)')).rejects.toThrow(refusedAs('too-deep'));
      expect(await evaluateMath('f(n) = n > 0 ? f(n - 1) : 0; f(112)')).toBe('[0]');
    });

    test('levels are closed when a call returns: a wide recursion is not deep', async () => {
      expect(await evaluateMath('f(n) = n > 0 ? f(n - 1) + f(n - 1) : 1; f(15)')).toBe('[32768]');
    });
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

  test(
    'a refused evaluation does not leave its budget to the next',
    async () => {
      await expect(evaluateMath('f(n) = n > 0 ? f(n - 1) + f(n - 1) : 1; f(40)')).rejects.toThrow(
        refusedAs('too-large'),
      );
      expect(await evaluateMath('f(n) = n > 0 ? f(n - 1) + f(n - 1) : 1; f(10)')).toBe('[1024]');
    },
    SLOW_REFUSAL_MS,
  );
});

describe('input without a statement', () => {
  // mathjs parses these to an empty constant; nothing in them is a function, a name or a syntax that is not allowed.
  test.each(['   ', ';', ' ; ; ', '\n', '\t\n ', '# a note', '  # a note\n; # another'])(
    '%j is an invalid expression, not a disabled one',
    async (expression) => {
      await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('invalid-expression'));
    },
  );

  test.each([
    ['a statement after a comment line', '# a note\n2 + 2', '[4]'],
    ['a comment after a statement', '2 + 2 # a note', '4'],
    ['empty statements around one', '; 1 ;; 2', '[2]'],
  ])('%s is still evaluated', async (_name, expression, result) => {
    expect(await evaluateMath(expression)).toBe(result);
  });
});

// mathjs's combinatorics loop once per factor of the result, and its product helper halves a range with a 32-bit shift,
// so large arguments cost time without limit (or never end) and an overflow comes out as NaN. combinatorics.ts answers
// those at once; for every other argument the result must be exactly plain mathjs's.
describe('combinatorics and other functions that loop as long as an argument says', () => {
  if (!all) throw new Error('mathjs was loaded without its factory functions.');
  const plain = create(all);
  const FORMAT = { precision: 14, lowerExp: -7, upperExp: 15 } as const;

  // NaN included: below 1,024 factors mathjs can overflow on the way to a result that would fit (C(1000, 500) is about
  // 2.7e299), and that is left as mathjs gives it.
  test.each([
    'combinations(7, 5)',
    'combinations(52, 5)',
    'combinations(0, 0)',
    'combinations(5, 0)',
    'combinations(5, 5)',
    'combinations(60, 30)',
    'combinations(100, 50)',
    'combinations(1000, 500)',
    'combinations(1030, 515)',
    'combinations(1e9, 100)',
    'combinations(2047, 1023)',
    'combinations(9007199254740991, 2)',
    'combinations(true, 1)',
    'combinationsWithRep(7, 5)',
    'combinationsWithRep(10, 3)',
    'combinationsWithRep(1, 0)',
    'combinationsWithRep(1, 1e6)',
    'combinationsWithRep(2, 3e9)',
    'combinationsWithRep(500, 500)',
    'combinationsWithRep(1024, 2)',
    'permutations(5)',
    'permutations(5, 3)',
    'permutations(10, 10)',
    'permutations(170, 170)',
    'permutations(1e6, 170)',
    'permutations(5e8, 2)',
    'permutations(2e9, 1)',
    'permutations(200, 0)',
    'permutations(1e15)',
    'factorial(170)',
    'factorial(171)',
    'factorial(1e15)',
    'gamma(0.5)',
    'gamma(1e300)',
    'isPrime(97)',
    'isPrime(2147483647)',
    'isPrime(7.5)',
    'isPrime(-Infinity)',
    'zeta(2)',
    'zeta(-1)',
    'zeta(-1000)',
    'zeta(0.5 + 14.134725i)',
    'zeta(2 + 50i)',
    'zeta(2 + 79.9i)',
    'zeta(80i)',
    'zeta(-50 - 100i)',
    'zeta(1e300 + 200i)',
  ])('%s gives what plain mathjs gives', async (expression) => {
    expect(await evaluateMath(expression)).toBe(plain.format(plain.evaluate(expression), FORMAT));
  });

  test.each([
    'combinations(5, 7)',
    'combinations(2.5, 1)',
    'combinations(-1, 0)',
    'combinations(Infinity, 2)',
    'combinations(NaN, 2)',
    'combinationsWithRep(0, 1)',
    'combinationsWithRep(3, -1)',
    'permutations(3, 5)',
    'permutations(1e12, 0.5)',
    'permutations(-1)',
  ])('%s is refused, as plain mathjs refuses it', async (expression) => {
    expect(() => {
      plain.evaluate(expression);
    }).toThrow();
    await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('invalid-expression'));
  });

  test.each([
    // At least 1,024 factors that are each at least 2: the result is above the largest double.
    ['combinations(1e9, 5e8)', 'Infinity'],
    ['combinations(1e12, 5e11)', 'Infinity'],
    ['combinations(1e300, 5e299)', 'Infinity'],
    ['combinations(2048, 1024)', 'Infinity'],
    ['combinationsWithRep(1e12, 5e11)', 'Infinity'],
    ['combinationsWithRep(1025, 1024)', 'Infinity'],
    // mathjs gives NaN here, after overflowing on the way.
    ['combinations(1e6, 5e5)', 'Infinity'],
    // A product of 171 or more distinct positive integers is at least 171!.
    ['permutations(1e12, 5e11)', 'Infinity'],
    ['permutations(5e9, 5e9)', 'Infinity'],
    ['permutations(9007199254740992, 171)', 'Infinity'],
    // mathjs loops for ever: Infinity % 2 is NaN, and i * i <= Infinity holds for every i.
    ['isPrime(Infinity)', 'false'],
    ['isPrime(1e500)', 'false'],
    // mathjs needs a time proportional to the square of the imaginary part, and from |Im| = 80 on its sum takes
    // factorials above 170, which make it NaN: the same NaN, at once.
    ['zeta(1e6i)', 'NaN + NaNi'],
    ['zeta(3 - 1e12i)', 'NaN + NaNi'],
  ])('%s is %s, at once', async (expression, result) => {
    expect(await evaluateMath(expression)).toBe(result);
  });

  // mathjs's series length is round(19.5 + 0.9 |Im|), which is NaN for a NaN part: its loop then never ends. A
  // synchronous loop cannot be interrupted by a test timeout, so the evaluation runs in a worker that is stopped
  // when it overruns, and the hang then fails the test instead of blocking the run.
  test.each(['zeta(2)', 'zeta(complex(NaN, 5))', 'zeta(complex(5, NaN))', 'zeta(complex(NaN, NaN))'])(
    '%s ends',
    async (expression) => {
      // The worker imports the .ts file directly, which relies on Node's type stripping (Node 24).
      const worker = new Worker(
        `import { evaluateMath } from ${JSON.stringify(new URL('./math.ts', import.meta.url).href)};
         import { parentPort, workerData } from 'node:worker_threads';
         evaluateMath(workerData).then(
           (text) => parentPort.postMessage({ text }),
           (error) => parentPort.postMessage({ code: error.code }),
         );`,
        { eval: true, workerData: expression, type: 'module' } as ConstructorParameters<typeof Worker>[1],
      );
      const stopped = setTimeout(() => void worker.terminate(), 5_000);
      try {
        const outcome = await Promise.race([
          (once(worker, 'message') as Promise<[{ text?: string; code?: string }]>).then(([message]) => message),
          once(worker, 'exit').then(() => Promise.reject(new Error(`${expression} did not end within 5 s`))),
        ]);
        expect(outcome.text !== undefined || outcome.code === 'invalid-expression').toBe(true);
      } finally {
        clearTimeout(stopped);
        await worker.terminate();
      }
    },
    10_000,
  );

  test.each([
    // Above 2^53 adding one to an integer gives the same integer, so mathjs's loop never ends.
    'combinations(9007199254740992, 2)',
    'combinations(1e17, 0)',
    'combinations(1e300, 1e300)',
    // A product past 2^31 is halved wrongly by mathjs: it never ends, overflows the stack or gives a wrong number.
    'combinationsWithRep(3e9, 2)',
    'combinationsWithRep(5, 1e17)',
    'permutations(5e9, 2)',
    'permutations(9007199254740991, 2)',
    // Above 2^53 mathjs gives 1e17 for an empty product, which is 1.
    'permutations(1e17, 0)',
    'combinationsWithRep(1, 1e17)',
  ])('%s is too large for the algorithm and refused', async (expression) => {
    await expect(evaluateMath(expression)).rejects.toThrow(refusedAs('too-large'));
  });

  test('the too-large message also fits a refused argument', async () => {
    await expect(evaluateMath('permutations(5e9, 2)')).rejects.toThrow(
      expect.objectContaining({ code: 'too-large', message: expect.stringContaining('arguments') as string }),
    );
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
