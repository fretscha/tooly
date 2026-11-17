import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// Listed here, not imported from core: a spec may not import values (see docs/adding-a-tool.md).
const SEPARATORS = ['colon', 'hyphen', 'dot', 'none'] as const;

export const generateModeSpec = defineModeSpec({
  id: 'generate',
  title: 'Generate',
  input: v.object({
    count: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(100)), 1),
    prefix: v.optional(v.pipe(v.string(), v.maxLength(17)), ''),
    separator: v.optional(v.picklist(SEPARATORS), 'colon'),
    uppercase: v.optional(v.boolean(), true),
  }),
  output: v.object({ addresses: v.array(v.string()) }),
  runsOn: 'browser',
  persistFields: ['separator', 'uppercase'],
  ui: { run: 'submit' },
  example: { count: 3, prefix: '00:1A:2B', separator: 'colon', uppercase: true },
});

export const lookupModeSpec = defineModeSpec({
  id: 'lookup',
  title: 'Vendor lookup',
  input: v.object({ address: v.pipe(v.string(), v.maxLength(32)) }),
  output: v.object({
    prefix: v.string(),
    vendor: v.string(),
    found: v.boolean(),
    locallyAdministered: v.boolean(),
    multicast: v.boolean(),
  }),
  runsOn: 'browser',
  urlFields: ['address'],
  example: { address: '00:00:0C:12:34:56' },
});

export const macSpec = defineToolSpec({
  slug: 'mac',
  name: 'MAC addresses',
  description:
    'Generate random MAC addresses, optionally under a vendor prefix and in the separator style you need, or look up the vendor registered for a MAC address.',
  category: 'network',
  keywords: ['mac', 'mac address', 'oui', 'vendor', 'manufacturer', 'ethernet', 'hardware address', 'network'],
  aliases: [
    { slug: 'mac-address-generator', mode: 'generate' },
    { slug: 'mac-address-lookup', mode: 'lookup' },
  ],
  modes: [generateModeSpec, lookupModeSpec],
});
