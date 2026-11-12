export const KINDS = ['uuid-v1', 'uuid-v4', 'uuid-v5', 'uuid-v6', 'uuid-v7', 'ulid', 'nanoid'] as const;
export type Kind = (typeof KINDS)[number];

export function isKind(value: unknown): value is Kind {
  return (KINDS as readonly unknown[]).includes(value);
}

/** Display names; ids are technical terms, the same in every language. */
export function kindLabel(kind: Kind): string {
  if (kind.startsWith('uuid-')) return `UUID ${kind.slice('uuid-'.length)}`;
  return kind === 'ulid' ? 'ULID' : 'Nano ID';
}

export interface GenerateFields {
  kind: Kind;
  count: number | undefined;
  namespace: string;
  name: string;
}
