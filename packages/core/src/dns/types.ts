export type DnsRecordType = 'A' | 'AAAA' | 'CNAME' | 'MX' | 'NS' | 'TXT' | 'SOA' | 'CAA' | 'SRV' | 'PTR';

export interface DnsResolver {
  resolve(name: string, type: DnsRecordType): Promise<string[]>;
}
