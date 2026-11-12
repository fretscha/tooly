// tr46 ships no types; only the slice we call is declared.
declare module 'tr46' {
  export interface ToAsciiOptions {
    checkBidi?: boolean;
    checkHyphens?: boolean;
    checkJoiners?: boolean;
    transitionalProcessing?: boolean;
    useSTD3ASCIIRules?: boolean;
    verifyDNSLength?: boolean;
  }
  /** Returns null when the name is invalid under UTS #46. */
  export function toASCII(domainName: string, options?: ToAsciiOptions): string | null;
}
