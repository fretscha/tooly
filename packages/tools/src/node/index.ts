// Node-only entry (`@tooly/tools/node`); deliberately not re-exported from the package's main entry.
export { createNodeDnsResolver, formatDnsRecords, type NodeResolverFactory, type NodeResolverLike } from './dns.ts';
export { parseDnsServers } from './dnsServers.ts';
