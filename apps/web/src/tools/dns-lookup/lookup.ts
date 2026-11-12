export interface LookupOutput {
  name: string;
  results: Array<{ type: string; records: string[]; error?: 'not-found' | 'timeout' | 'failed' }>;
}
