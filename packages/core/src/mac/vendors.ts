let table: Promise<ReadonlyMap<string, string>> | undefined;

/**
 * The registry is about 1.7 MB of text, so it is a chunk of its own, fetched when a lookup first runs and parsed once.
 * The literal path lets the bundler find the module.
 */
export function loadVendors(): Promise<ReadonlyMap<string, string>> {
  table ??= import('./oui.generated.ts').then(({ OUI_TABLE }) => {
    const vendors = new Map<string, string>();
    for (const row of OUI_TABLE.split('\n')) {
      const tab = row.indexOf('\t');
      if (tab > 0) vendors.set(row.slice(0, tab), row.slice(tab + 1));
    }
    return vendors;
  });
  return table;
}
