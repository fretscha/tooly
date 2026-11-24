import type { ToolDef } from './contract.ts';
import { createRegistry } from './registry.ts';
import { asciiArtTool } from './tools/ascii-art/tool.ts';
import { baseTool } from './tools/base/tool.ts';
import { basicAuthTool } from './tools/basic-auth/tool.ts';
import { benchmarkTool } from './tools/benchmark/tool.ts';
import { bip39Tool } from './tools/bip39/tool.ts';
import { cameraTool } from './tools/camera/tool.ts';
import { chmodTool } from './tools/chmod/tool.ts';
import { codecTool } from './tools/codec/tool.ts';
import { colorTool } from './tools/color/tool.ts';
import { containersTool } from './tools/containers/tool.ts';
import { cronTool } from './tools/cron/tool.ts';
import { dateTimeTool } from './tools/date-time/tool.ts';
import { deviceInfoTool } from './tools/device-info/tool.ts';
import { diffTool } from './tools/diff/tool.ts';
import { dnsLookupTool } from './tools/dns-lookup/tool.ts';
import { emailNormalizeTool } from './tools/email-normalize/tool.ts';
import { emojiTool } from './tools/emoji/tool.ts';
import { encryptTool } from './tools/encrypt/tool.ts';
import { etaTool } from './tools/eta/tool.ts';
import { fileBase64Tool } from './tools/file-base64/tool.ts';
import { formatTool } from './tools/format/tool.ts';
import { gitCheatSheetTool } from './tools/git-cheat-sheet/tool.ts';
import { hashTool } from './tools/hash/tool.ts';
import { httpStatusTool } from './tools/http-status/tool.ts';
import { ibanTool } from './tools/iban/tool.ts';
import { idTool } from './tools/id/tool.ts';
import { ipTool } from './tools/ip/tool.ts';
import { jwtTool } from './tools/jwt/tool.ts';
import { keyPairTool } from './tools/key-pair/tool.ts';
import { keycodeTool } from './tools/keycode/tool.ts';
import { linesTool } from './tools/lines/tool.ts';
import { loremTool } from './tools/lorem/tool.ts';
import { macTool } from './tools/mac/tool.ts';
import { markdownTool } from './tools/markdown/tool.ts';
import { mathTool } from './tools/math/tool.ts';
import { metaTagsTool } from './tools/meta-tags/tool.ts';
import { mimeTool } from './tools/mime/tool.ts';
import { otpTool } from './tools/otp/tool.ts';
import { passwordHashTool } from './tools/password-hash/tool.ts';
import { passwordStrengthTool } from './tools/password-strength/tool.ts';
import { pdfSignatureTool } from './tools/pdf-signature/tool.ts';
import { phoneTool } from './tools/phone/tool.ts';
import { qrTool } from './tools/qr/tool.ts';
import { randomPortTool } from './tools/random-port/tool.ts';
import { regexTool } from './tools/regex/tool.ts';
import { richTextTool } from './tools/rich-text/tool.ts';
import { romanTool } from './tools/roman/tool.ts';
import { safelinkTool } from './tools/safelink/tool.ts';
import { sqlFormatTool } from './tools/sql-format/tool.ts';
import { stopwatchTool } from './tools/stopwatch/tool.ts';
import { svgPlaceholderTool } from './tools/svg-placeholder/tool.ts';
import { textStatsTool } from './tools/text-stats/tool.ts';
import { textTransformTool } from './tools/text-transform/tool.ts';
import { tokenTool } from './tools/token/tool.ts';
import { unitsTool } from './tools/units/tool.ts';
import { urlTool } from './tools/url/tool.ts';
import { userAgentTool } from './tools/user-agent/tool.ts';

export * from './contract.ts';
export * from './deps.ts';
export * from './issues.ts';
export * from './legacySlugs.ts';
export * from './registry.ts';

// One line per tool: add the imported manifest here.
const tools: ToolDef[] = [
  asciiArtTool,
  baseTool,
  basicAuthTool,
  benchmarkTool,
  bip39Tool,
  cameraTool,
  chmodTool,
  codecTool,
  colorTool,
  containersTool,
  cronTool,
  dateTimeTool,
  deviceInfoTool,
  diffTool,
  dnsLookupTool,
  emailNormalizeTool,
  emojiTool,
  encryptTool,
  etaTool,
  fileBase64Tool,
  formatTool,
  gitCheatSheetTool,
  hashTool,
  httpStatusTool,
  ibanTool,
  idTool,
  ipTool,
  jwtTool,
  keyPairTool,
  keycodeTool,
  linesTool,
  loremTool,
  macTool,
  markdownTool,
  mathTool,
  metaTagsTool,
  mimeTool,
  otpTool,
  passwordHashTool,
  passwordStrengthTool,
  pdfSignatureTool,
  phoneTool,
  qrTool,
  randomPortTool,
  regexTool,
  richTextTool,
  romanTool,
  safelinkTool,
  sqlFormatTool,
  stopwatchTool,
  svgPlaceholderTool,
  textStatsTool,
  textTransformTool,
  tokenTool,
  unitsTool,
  urlTool,
  userAgentTool,
];

export const registry = createRegistry(tools);
