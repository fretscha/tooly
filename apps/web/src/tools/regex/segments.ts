/** The part of a match the highlighting needs; positions are UTF-16 code units. */
export interface Span {
  index: number;
  end: number;
}

export type Segment = { kind: 'plain'; text: string } | { kind: 'mark'; text: string; style: 'a' | 'b' | 'empty' };

/**
 * Cuts the text into plain runs and matched runs. Matches arrive in order and never overlap, so one pass is enough;
 * adjacent matches alternate their style so that where one ends and the next begins stays visible.
 */
export function segmentText(text: string, matches: readonly Span[]): Segment[] {
  const segments: Segment[] = [];
  let position = 0;
  let toggle = false;
  for (const match of matches) {
    if (match.index > position) segments.push({ kind: 'plain', text: text.slice(position, match.index) });
    const matched = text.slice(match.index, match.end);
    if (matched === '') {
      segments.push({ kind: 'mark', text: '', style: 'empty' });
    } else {
      segments.push({ kind: 'mark', text: matched, style: toggle ? 'b' : 'a' });
      toggle = !toggle;
    }
    position = Math.max(position, match.end);
  }
  if (position < text.length) segments.push({ kind: 'plain', text: text.slice(position) });
  return segments;
}
