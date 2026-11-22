// Plain text that looks like formatting, at sizes the editor accepts (at most 100,000 characters). Tiptap's mark paste
// rules once ran on every match of such a paste, with time and memory growing with the square of the matches: 4,000
// backtick runs (16 KB) took 6 s and 435 MB, 50,000 crashed the renderer, ` *a` x 16,000 took 24 s. The editor must
// take each one as the text it is.
export const RULE_PASTES: Record<string, string> = {
  backtickRuns4000: '`a` '.repeat(4_000),
  backtickRuns8000: '`a` '.repeat(8_000),
  backtickRuns25000: '`a` '.repeat(25_000),
  starRuns16000: ' *a'.repeat(16_000),
  starRuns33000: ' *a'.repeat(33_000),
  boldLines4000: '**a**\n'.repeat(4_000),
  boldLines16000: '**a**\n'.repeat(16_000),
  boldRuns12000: '**a** '.repeat(12_000),
  italicRuns25000: '_a_ '.repeat(25_000),
  strikeRuns12000: '~~a~~ '.repeat(12_000),
  mixed: '**a** *b* ~~c~~ `d` '.repeat(5_000),
  headingLines: '# a\n'.repeat(25_000),
  listLines: '- a\n'.repeat(25_000),
  orderedLines: '1. a\n'.repeat(20_000),
};
