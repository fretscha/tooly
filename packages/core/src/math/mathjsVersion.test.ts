import { version } from 'mathjs';
import { describe, expect, test } from 'vitest';

/** The mathjs release whose source the allowlist, the wrapped compilers and the combinatorics bounds were read against. */
const AUDITED_VERSION = '15.2.0';

describe('mathjs', () => {
  // The math tool's safety rests on what this one release does inside: the functions on ALLOWED_FUNCTIONS (math.ts),
  // the two private `_compile` methods restrictUserFunctions wraps, the `rawArgs` protocol of the short-circuit
  // functions, and the loops combinatorics.ts bounds. The tests pin the holes found so far, not unknown ones, so a new
  // release could pass them and still be unsafe. A bump therefore needs, before this constant changes: the allowlist
  // and the two wrapped methods re-read against the new source, combinatorics.ts checked against the new loops, and the
  // measurements re-run (the nesting and stack margins, the pool's "math on the real registry" test and the
  // performance e2e's time-limit test). Dependabot proposes mathjs in a pull request of its own for this reason.
  test(`is exactly the audited release ${AUDITED_VERSION}`, () => {
    expect(
      version,
      `mathjs ${version} is installed, but the math evaluator was audited against ${AUDITED_VERSION}. Re-read ` +
        'ALLOWED_FUNCTIONS, the wrapped AssignmentNode and FunctionAssignmentNode compilers and combinatorics.ts against ' +
        'the new source, re-run the stack and memory measurements, then update AUDITED_VERSION.',
    ).toBe(AUDITED_VERSION);
  });
});
