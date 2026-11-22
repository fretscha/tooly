// Plain text that looks like formatting. Tiptap's mark paste rules once ran on every match of such a paste, with time
// and memory growing with the square of the matches: 4,000 backtick runs (16 KB) took 6 s and 435 MB, 50,000 crashed
// the renderer, ` *a` x 16,000 took 24 s. The editor must take each one that fits in the document as the text it is,
// and refuse the others whole; every family has at least one shape that fits.
export const RULE_PASTES: Record<string, string> = {
  backtickRuns4000: '`a` '.repeat(4_000),
  backtickRuns8000: '`a` '.repeat(8_000),
  backtickRuns25000: '`a` '.repeat(25_000),
  starRuns8000: ' *a'.repeat(8_000),
  starRuns16000: ' *a'.repeat(16_000),
  starRuns33000: ' *a'.repeat(33_000),
  boldLines1400: '**a**\n'.repeat(1_400),
  boldLines4000: '**a**\n'.repeat(4_000),
  boldLines16000: '**a**\n'.repeat(16_000),
  boldRuns4000: '**a** '.repeat(4_000),
  boldRuns12000: '**a** '.repeat(12_000),
  italicRuns6000: '_a_ '.repeat(6_000),
  italicRuns25000: '_a_ '.repeat(25_000),
  strikeRuns4000: '~~a~~ '.repeat(4_000),
  strikeRuns12000: '~~a~~ '.repeat(12_000),
  mixed1200: '**a** *b* ~~c~~ `d` '.repeat(1_200),
  mixed: '**a** *b* ~~c~~ `d` '.repeat(5_000),
  headingLines1400: '# a\n'.repeat(1_400),
  headingLines: '# a\n'.repeat(25_000),
  listLines1400: '- a\n'.repeat(1_400),
  listLines: '- a\n'.repeat(25_000),
  orderedLines1400: '1. a\n'.repeat(1_400),
  orderedLines: '1. a\n'.repeat(20_000),
};

// The reviewers' slow shapes for the editor itself: one long line alternating right-to-left and left-to-right
// characters (Chrome's caret placement in it grows with the square of its length: 100,000 characters took 6.7 s to
// answer a click and 9.9 s per keystroke), 50,001 one-letter lines (select-all and a format crashed the renderer),
// and one line of asterisks (2.5 s per keystroke at 99,999). At their old sizes each is refused; cut to the cap, each
// is taken and the page still answers.
export const CAP_PASTES: Record<string, string> = {
  hebrewLatin100000: '\u05D0b'.repeat(50_000),
  arabicLatin100000: '\u0627b'.repeat(50_000),
  rlmLatin100000: '\u200Fb'.repeat(50_000),
  oneLetterLines50001: 'a\n'.repeat(50_000),
  asterisks99999: '*'.repeat(99_999),
  hebrewLatinAtCap: '\u05D0b'.repeat(12_500),
  arabicLatinAtCap: '\u0627b'.repeat(12_500),
  oneLetterLinesAtCap: `${'a\n'.repeat(1_499)}a`,
  asterisksAtCap: '*'.repeat(25_000),
};
