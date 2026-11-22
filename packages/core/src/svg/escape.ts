// Tab and line breaks are the only control characters text legitimately holds. DEL and the C1 range are dropped too:
// XML 1.0 discourages them and renderers treat them inconsistently. U+FFFE and U+FFFF are not allowed in XML at all,
// so one would make the whole document ill-formed and the image would not show.
// eslint-disable-next-line no-control-regex -- the control characters are what the pattern is for
const DROPPED = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f￾￿]/g;
const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** `&`, `<`, `>`, `"` and `'` as entities; control characters other than tab and line breaks are dropped. */
export function escapeMarkup(text: string): string {
  return text.replace(DROPPED, '').replace(/[&<>"']/g, (char) => ENTITIES[char] ?? char);
}
