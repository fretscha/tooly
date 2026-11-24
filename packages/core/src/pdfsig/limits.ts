export const MAX_PDF_BYTES = 10_485_760;
// Lowered from 50 by measurement (plan 2F, Task 2): 25 signatures that each carry a valid CMS just under
// MAX_CMS_NODES, over a 10 MiB file, take about 1.3 s in Node; 50 took about 2.6 s.
export const MAX_SIGNATURES = 25;
export const MAX_CMS_BYTES = 262_144;
export const MAX_CERTIFICATES = 100;
// Twice the hex digits a blob may have, plus the brackets: leaves room for whitespace between digits.
export const MAX_GAP_BYTES = 4 * MAX_CMS_BYTES + 2;
// How far from a /ByteRange token the dictionary around it is read (each way), in bytes.
export const DICT_WINDOW_BYTES = 4096;
// One work budget per match for the whole /SubFilter look-around, in bytes examined: a hostile file cannot make the
// look-around cost more than this per match, however its hex strings and brackets are laid out.
export const MAX_DICT_SCAN_BYTES = 2 * DICT_WINDOW_BYTES + MAX_GAP_BYTES;
