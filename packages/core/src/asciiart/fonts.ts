// One loader per font, each with a literal path so the bundler makes a chunk of its own: a font is fetched only when
// someone draws with it. figlet's own loaders fetch over the network and are never called.
export const FONT_LOADERS = {
  standard: () => import('figlet/importable-fonts/Standard.js'),
  slant: () => import('figlet/importable-fonts/Slant.js'),
  big: () => import('figlet/importable-fonts/Big.js'),
  small: () => import('figlet/importable-fonts/Small.js'),
  banner: () => import('figlet/importable-fonts/Banner.js'),
  block: () => import('figlet/importable-fonts/Block.js'),
  bubble: () => import('figlet/importable-fonts/Bubble.js'),
  digital: () => import('figlet/importable-fonts/Digital.js'),
  doom: () => import('figlet/importable-fonts/Doom.js'),
  ghost: () => import('figlet/importable-fonts/Ghost.js'),
  graffiti: () => import('figlet/importable-fonts/Graffiti.js'),
  isometric1: () => import('figlet/importable-fonts/Isometric1.js'),
  lean: () => import('figlet/importable-fonts/Lean.js'),
  mini: () => import('figlet/importable-fonts/Mini.js'),
  script: () => import('figlet/importable-fonts/Script.js'),
  shadow: () => import('figlet/importable-fonts/Shadow.js'),
  speed: () => import('figlet/importable-fonts/Speed.js'),
  'star-wars': () => import('figlet/importable-fonts/Star Wars.js'),
  'larry-3d': () => import('figlet/importable-fonts/Larry 3D.js'),
  'ansi-shadow': () => import('figlet/importable-fonts/ANSI Shadow.js'),
} as const satisfies Record<string, () => Promise<{ default: string }>>;
