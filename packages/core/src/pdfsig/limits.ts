export const MAX_PDF_BYTES = 10_485_760;
export const MAX_SIGNATURES = 50;
export const MAX_CMS_BYTES = 262_144;
export const MAX_CERTIFICATES = 100;
// Twice the hex digits a blob may have, plus the brackets: leaves room for whitespace between digits.
export const MAX_GAP_BYTES = 4 * MAX_CMS_BYTES + 2;
