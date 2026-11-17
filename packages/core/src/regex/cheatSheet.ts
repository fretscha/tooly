export type CheatSection =
  'characters' | 'classes' | 'anchors' | 'quantifiers' | 'groups' | 'lookaround' | 'flags' | 'replacement';

export interface CheatEntry {
  /** Stable snake_case id; the web UI looks its translated meaning up by it. */
  id: string;
  section: CheatSection;
  syntax: string;
  /** English fallback of the translated meaning; at most 120 characters. */
  meaning: string;
}

const entry = (id: string, section: CheatSection, syntax: string, meaning: string): CheatEntry => ({
  id,
  section,
  syntax,
  meaning,
});

// Written for the JavaScript flavour only. A syntax holding "…" is a template with a part to fill in; every other
// pattern entry is a complete pattern that compiles with the u flag (a test checks it).
export const REGEX_CHEAT_SHEET: readonly CheatEntry[] = [
  entry('char_dot', 'characters', '.', 'Any one character except a line break (with the s flag, line breaks too).'),
  entry('char_escape', 'characters', '\\.', 'A backslash makes a special character literal: this matches a real dot.'),
  entry('char_tab', 'characters', '\\t', 'A tab character.'),
  entry('char_newline', 'characters', '\\n', 'A line feed (newline) character.'),
  entry('char_return', 'characters', '\\r', 'A carriage return character.'),
  entry('char_hex', 'characters', '\\x41', 'The character with the two-digit hexadecimal code 41 (the letter A).'),
  entry('char_unicode', 'characters', '\\u00e9', 'The character with the four-digit hexadecimal code unit 00e9 (é).'),
  entry(
    'char_codepoint',
    'characters',
    '\\u{1F600}',
    'A code point of any size by its hexadecimal number (needs u or v).',
  ),
  entry('char_control', 'characters', '\\cJ', 'A control character: a backslash, c and a letter (here a line feed).'),
  entry('char_nul', 'characters', '\\0', 'The NUL character (code 0), when no digit follows it.'),
  entry('char_alt', 'characters', 'a|b', 'Alternation: matches what is on the left or what is on the right.'),

  entry('class_digit', 'classes', '\\d', 'One digit, 0 to 9.'),
  entry('class_not_digit', 'classes', '\\D', 'One character that is not a digit.'),
  entry('class_word', 'classes', '\\w', 'One letter A to Z or a to z, digit or underscore (no accented letters).'),
  entry('class_not_word', 'classes', '\\W', 'One character that \\w does not match.'),
  entry('class_space', 'classes', '\\s', 'One whitespace character: space, tab, line break and other Unicode spaces.'),
  entry('class_not_space', 'classes', '\\S', 'One character that is not whitespace.'),
  entry('class_set', 'classes', '[abc]', 'A set: one character that is a, b or c.'),
  entry('class_negated', 'classes', '[^abc]', 'A negated set: one character that is none of a, b and c.'),
  entry('class_range', 'classes', '[a-f0-9]', 'A range inside a set: one character from a to f or 0 to 9.'),
  entry('class_backspace', 'classes', '[\\b]', 'Inside a set, \\b is the backspace character, not a word boundary.'),
  entry(
    'class_property',
    'classes',
    '\\p{L}',
    'One character with a Unicode property, here any letter (needs u or v).',
  ),
  entry('class_property_not', 'classes', '\\P{L}', 'One character without that Unicode property (needs u or v).'),

  entry('anchor_start', 'anchors', '^', 'The start of the text (with the m flag, the start of every line).'),
  entry('anchor_end', 'anchors', '$', 'The end of the text (with the m flag, the end of every line).'),
  entry('anchor_word', 'anchors', '\\b', 'A word boundary: between a \\w character and one that is not.'),
  entry('anchor_not_word', 'anchors', '\\B', 'A position that is not a word boundary.'),

  entry('quant_star', 'quantifiers', 'a*', 'Zero or more of the preceding item.'),
  entry('quant_plus', 'quantifiers', 'a+', 'One or more of the preceding item.'),
  entry('quant_optional', 'quantifiers', 'a?', 'Zero or one of the preceding item: it is optional.'),
  entry('quant_exact', 'quantifiers', 'a{3}', 'Exactly 3 of the preceding item.'),
  entry('quant_min', 'quantifiers', 'a{3,}', '3 or more of the preceding item.'),
  entry('quant_range', 'quantifiers', 'a{3,5}', 'Between 3 and 5 of the preceding item.'),
  entry('quant_lazy', 'quantifiers', 'a+?', 'A question mark after a quantifier makes it lazy: as few as possible.'),
  entry('quant_lazy_star', 'quantifiers', 'a*?', 'The lazy form of *: zero or more, taking as few as it can.'),
  entry(
    'quant_lazy_range',
    'quantifiers',
    'a{2,5}?',
    'The lazy form of a range: starts with the minimum and grows only if needed.',
  ),

  entry(
    'group_capture',
    'groups',
    '(…)',
    'A capturing group: groups the parts inside and remembers what they matched.',
  ),
  entry('group_named', 'groups', '(?<name>…)', 'A named capturing group, read by its name instead of its number.'),
  entry(
    'group_noncapturing',
    'groups',
    '(?:…)',
    'A non-capturing group: groups the parts inside without remembering them.',
  ),
  entry('group_backref', 'groups', '(a)\\1', 'A backreference: matches the same text as the numbered group did.'),
  entry(
    'group_named_backref',
    'groups',
    '(?<w>a)\\k<w>',
    'A named backreference: matches the same text as the named group did.',
  ),
  entry(
    'group_alternation',
    'groups',
    '(?:cat|dog)s',
    'A group with alternatives, so the choice applies only inside it.',
  ),

  entry('look_ahead', 'lookaround', 'a(?=b)', 'Lookahead: a, but only when b follows. The b is not part of the match.'),
  entry('look_ahead_negative', 'lookaround', 'a(?!b)', 'Negative lookahead: a, but only when b does not follow.'),
  entry(
    'look_behind',
    'lookaround',
    '(?<=a)b',
    'Lookbehind: b, but only when a comes before it. The a is not part of the match.',
  ),
  entry(
    'look_behind_negative',
    'lookaround',
    '(?<!a)b',
    'Negative lookbehind: b, but only when a does not come before it.',
  ),

  entry('flag_g', 'flags', 'g', 'Global: find every match, not only the first. The tester always lists all of them.'),
  entry('flag_i', 'flags', 'i', 'Ignore case: a matches A.'),
  entry('flag_m', 'flags', 'm', 'Multiline: ^ and $ match at every line, not only at the ends of the text.'),
  entry('flag_s', 'flags', 's', 'Dot matches all: . also matches a line break.'),
  entry(
    'flag_u',
    'flags',
    'u',
    'Unicode: reads the pattern as code points and enables property and code point escapes.',
  ),
  entry(
    'flag_v',
    'flags',
    'v',
    'The newer Unicode mode: u plus set operations and string properties in sets. Not with u.',
  ),
  entry('flag_y', 'flags', 'y', 'Sticky: a match must start exactly where the search starts.'),
  entry('flag_d', 'flags', 'd', 'Indices: also records the start and end of each group. The tester does not use it.'),

  entry('repl_group', 'replacement', '$1', 'In a replacement string: the text of the numbered group.'),
  entry('repl_named', 'replacement', '$<name>', 'In a replacement string: the text of the named group.'),
  entry('repl_match', 'replacement', '$&', 'In a replacement string: the whole match.'),
  entry('repl_before', 'replacement', '$`', 'In a replacement string: the text before the match.'),
  entry('repl_after', 'replacement', "$'", 'In a replacement string: the text after the match.'),
  entry('repl_dollar', 'replacement', '$$', 'In a replacement string: a literal dollar sign.'),
];
