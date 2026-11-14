import type { ModeSpec } from '@tooly/tools/contract';

export interface OtpParams {
  secret: string;
  algorithm: 'sha1' | 'sha256' | 'sha512';
  /** A select holds strings; converted when the mode input is built. */
  digits: '6' | '7' | '8';
  /** undefined while the field is empty. */
  period: number | undefined;
}

export function defaultParams(): OtpParams {
  return { secret: '', algorithm: 'sha1', digits: '6', period: 30 };
}

/** The input shared by generate and verify; undefined while there is nothing to compute from yet. */
export function modeInput(params: OtpParams): Record<string, unknown> | undefined {
  if (params.secret.trim() === '' || params.period === undefined) return undefined;
  return {
    secret: params.secret,
    algorithm: params.algorithm,
    digits: Number(params.digits),
    period: params.period,
  };
}

export function findMode(modes: readonly ModeSpec[], id: string): ModeSpec | undefined {
  return modes.find((candidate) => candidate.id === id);
}
