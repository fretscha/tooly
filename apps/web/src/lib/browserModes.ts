import type { ModeDef, ToolDef } from '@tooly/tools/contract';

/**
 * Manifests of the tools whose modes run in the browser, one lazy chunk each, so the worker only loads the
 * libraries (jose, yaml, lossless-json, …) of the tool being used. Server-side tools are deliberately absent: their
 * manifests pull the DNS module and its Unicode tables, which must never reach the browser.
 */
const LOADERS: Record<string, () => Promise<ToolDef>> = {
  'ascii-art': () => import('@tooly/tools/tools/ascii-art').then((m) => m.asciiArtTool),
  base: () => import('@tooly/tools/tools/base').then((m) => m.baseTool),
  'basic-auth': () => import('@tooly/tools/tools/basic-auth').then((m) => m.basicAuthTool),
  benchmark: () => import('@tooly/tools/tools/benchmark').then((m) => m.benchmarkTool),
  bip39: () => import('@tooly/tools/tools/bip39').then((m) => m.bip39Tool),
  camera: () => import('@tooly/tools/tools/camera').then((m) => m.cameraTool),
  chmod: () => import('@tooly/tools/tools/chmod').then((m) => m.chmodTool),
  codec: () => import('@tooly/tools/tools/codec').then((m) => m.codecTool),
  color: () => import('@tooly/tools/tools/color').then((m) => m.colorTool),
  containers: () => import('@tooly/tools/tools/containers').then((m) => m.containersTool),
  cron: () => import('@tooly/tools/tools/cron').then((m) => m.cronTool),
  'date-time': () => import('@tooly/tools/tools/date-time').then((m) => m.dateTimeTool),
  'device-info': () => import('@tooly/tools/tools/device-info').then((m) => m.deviceInfoTool),
  diff: () => import('@tooly/tools/tools/diff').then((m) => m.diffTool),
  'email-normalize': () => import('@tooly/tools/tools/email-normalize').then((m) => m.emailNormalizeTool),
  emoji: () => import('@tooly/tools/tools/emoji').then((m) => m.emojiTool),
  encrypt: () => import('@tooly/tools/tools/encrypt').then((m) => m.encryptTool),
  eta: () => import('@tooly/tools/tools/eta').then((m) => m.etaTool),
  'file-base64': () => import('@tooly/tools/tools/file-base64').then((m) => m.fileBase64Tool),
  format: () => import('@tooly/tools/tools/format').then((m) => m.formatTool),
  'git-cheat-sheet': () => import('@tooly/tools/tools/git-cheat-sheet').then((m) => m.gitCheatSheetTool),
  hash: () => import('@tooly/tools/tools/hash').then((m) => m.hashTool),
  'http-status': () => import('@tooly/tools/tools/http-status').then((m) => m.httpStatusTool),
  iban: () => import('@tooly/tools/tools/iban').then((m) => m.ibanTool),
  id: () => import('@tooly/tools/tools/id').then((m) => m.idTool),
  ip: () => import('@tooly/tools/tools/ip').then((m) => m.ipTool),
  jwt: () => import('@tooly/tools/tools/jwt').then((m) => m.jwtTool),
  'key-pair': () => import('@tooly/tools/tools/key-pair').then((m) => m.keyPairTool),
  keycode: () => import('@tooly/tools/tools/keycode').then((m) => m.keycodeTool),
  lines: () => import('@tooly/tools/tools/lines').then((m) => m.linesTool),
  lorem: () => import('@tooly/tools/tools/lorem').then((m) => m.loremTool),
  mac: () => import('@tooly/tools/tools/mac').then((m) => m.macTool),
  markdown: () => import('@tooly/tools/tools/markdown').then((m) => m.markdownTool),
  math: () => import('@tooly/tools/tools/math').then((m) => m.mathTool),
  'meta-tags': () => import('@tooly/tools/tools/meta-tags').then((m) => m.metaTagsTool),
  mime: () => import('@tooly/tools/tools/mime').then((m) => m.mimeTool),
  otp: () => import('@tooly/tools/tools/otp').then((m) => m.otpTool),
  'password-hash': () => import('@tooly/tools/tools/password-hash').then((m) => m.passwordHashTool),
  'password-strength': () => import('@tooly/tools/tools/password-strength').then((m) => m.passwordStrengthTool),
  'pdf-signature': () => import('@tooly/tools/tools/pdf-signature').then((m) => m.pdfSignatureTool),
  phone: () => import('@tooly/tools/tools/phone').then((m) => m.phoneTool),
  qr: () => import('@tooly/tools/tools/qr').then((m) => m.qrTool),
  'random-port': () => import('@tooly/tools/tools/random-port').then((m) => m.randomPortTool),
  regex: () => import('@tooly/tools/tools/regex').then((m) => m.regexTool),
  'rich-text': () => import('@tooly/tools/tools/rich-text').then((m) => m.richTextTool),
  roman: () => import('@tooly/tools/tools/roman').then((m) => m.romanTool),
  safelink: () => import('@tooly/tools/tools/safelink').then((m) => m.safelinkTool),
  'sql-format': () => import('@tooly/tools/tools/sql-format').then((m) => m.sqlFormatTool),
  stopwatch: () => import('@tooly/tools/tools/stopwatch').then((m) => m.stopwatchTool),
  'svg-placeholder': () => import('@tooly/tools/tools/svg-placeholder').then((m) => m.svgPlaceholderTool),
  'text-stats': () => import('@tooly/tools/tools/text-stats').then((m) => m.textStatsTool),
  'text-transform': () => import('@tooly/tools/tools/text-transform').then((m) => m.textTransformTool),
  token: () => import('@tooly/tools/tools/token').then((m) => m.tokenTool),
  units: () => import('@tooly/tools/tools/units').then((m) => m.unitsTool),
  url: () => import('@tooly/tools/tools/url').then((m) => m.urlTool),
  'user-agent': () => import('@tooly/tools/tools/user-agent').then((m) => m.userAgentTool),
};

export async function loadBrowserMode(toolSlug: string, modeId: string): Promise<ModeDef | undefined> {
  const load = Object.hasOwn(LOADERS, toolSlug) ? LOADERS[toolSlug] : undefined;
  if (!load) return undefined;
  const tool = await load();
  return tool.modes.find((mode) => mode.id === modeId && mode.runsOn === 'browser');
}
