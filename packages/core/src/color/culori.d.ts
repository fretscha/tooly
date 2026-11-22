// culori ships no types; only the slice we call is declared.
declare module 'culori/fn' {
  export interface Color {
    mode: string;
    alpha?: number;
    [channel: string]: number | string | undefined;
  }
  export type Mode = object;
  export const modeA98: Mode;
  export const modeHsl: Mode;
  export const modeHwb: Mode;
  export const modeLab: Mode;
  export const modeLch: Mode;
  export const modeLrgb: Mode;
  export const modeOklab: Mode;
  export const modeOklch: Mode;
  export const modeP3: Mode;
  export const modeProphoto: Mode;
  export const modeRec2020: Mode;
  export const modeRgb: Mode;
  export const modeXyz50: Mode;
  export const modeXyz65: Mode;
  export function useMode(mode: Mode): (color: Color | string) => Color | undefined;
  /** Returns undefined for text it cannot read. */
  export function parse(text: string): Color | undefined;
  export function clampRgb(color: Color): Color;
  export const colorsNamed: Record<string, number>;
}
