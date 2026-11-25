export const MAX_PDF_BYTES = 10_485_760;
// Lowered from 50 by measurement (plan 2F, Task 2): over a 10 MiB file, 25 entries of an intact signature with 100
// certificates and 4,650 nodes took about 1.1 s in Node, 50 about 2.1 s. Entries that share a gap now share one parse
// (final fix), so the same 25 entries take about 0.2 s; 25 distinct gaps still cost 25 parses.
export const MAX_SIGNATURES = 25;
export const MAX_CMS_BYTES = 262_144;
export const MAX_CERTIFICATES = 100;
// Twice the hex digits a blob may have, plus the brackets: leaves room for whitespace between digits.
export const MAX_GAP_BYTES = 4 * MAX_CMS_BYTES + 2;
// The part of the look-around allowance below for the dictionary's own keys and strings, per direction, in bytes. It
// is not a window: the look-around stops when the allowance is spent, wherever that is.
export const DICT_WINDOW_BYTES = 4096;
// One work budget per match for the whole /SubFilter look-around, in bytes examined: room for the keys and strings
// on both sides plus one /Contents hex string. A hostile file cannot make the look-around cost more than this per
// match, however its hex strings, literal strings and brackets are laid out.
export const MAX_DICT_SCAN_BYTES = 2 * DICT_WINDOW_BYTES + MAX_GAP_BYTES;
// asn1js's own parser limits for one CMS blob, counted by the parser itself as it reads. Nesting deeper than 100 levels
// is never seen in CMS (a signature with its chain is about 15 deep), and a stack of that depth is safe in every engine.
// Parsing costs about 5 microseconds per node in asn1js and pkijs together. These limits bound the one parse of the
// blob; verify.ts keeps everything else within it: pkijs gets no attribute certificates or CRLs (it would re-parse
// parts of them on its own), its lazy getters that re-parse (Extension.parsedValue, PublicKeyInfo.parsedKey) are never
// read, and the only other parses (a subject key identifier, an ECDSA signature value, an RSA public key) allow one,
// three and three nodes.
// A certificate takes roughly 50 to 200 nodes, so a signer chain with a timestamp token fits; a CMS with large
// embedded CRLs does not and is unsupported with detail too-complex.
export const MAX_CMS_DEPTH = 100;
export const MAX_CMS_NODES = 5_000;
// Every string the report writes from the file (a subject or issuer name, a serial number's hex, a dotted OID of an
// unknown algorithm or curve) longer than this is cut, with … at the cut. Real values are far shorter; without a
// bound one certificate with a name of many invisible characters, each escaped as \XX pairs, made a 527 kB file give
// 32 MB of result, and a 255,000-byte serial 25.5 MB. The bound is applied while the string is written, so the work
// stops with the output.
export const MAX_NAME_CHARS = 1024;
// The signature data the main parse may read per call, over the distinct gaps (a gap that entries share counts once),
// in bytes. asn1js builds one object per arc of an OID and counts the OID as one node, so MAX_CMS_NODES does not bound
// a blob that is one long OID: about 0.29 s and 110 MB each, and 19 distinct ones in 10 MiB took 5.5 to 6.0 s. A gap
// is parsed only when its blob fits in what is left (the first always is), so the main parse never reads more than
// this. The few further parses (a subject key identifier per certificate, the signer's key, the signer's signature
// value and its certificate's signature value) decode separate parts of the same charged bytes once per gap, never per
// entry, so all asn1js parsing in a call stays within twice this. 1 MiB
// rather than 2: the worst case is about half (4 such blobs, about 1 s in Node instead of 2.7 s), which leaves room
// under the 5 s limit in a slower engine. Real files with several signatures carry far less than 1 MiB of them.
export const MAX_PARSED_CMS_BYTES = 1_048_576;
