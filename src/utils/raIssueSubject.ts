import * as jsrsasign from 'jsrsasign';
import { typeMapping, type SubjectItem } from '@/components/CertSubject/index.vue';

interface ProfileRdn {
  type?: string | { oid?: string; description?: string; name?: string };
  minOccurs?: number;
  maxOccurs?: number;
  regex?: string;
  value?: string;
  defaultValue?: string;
}

const oidTypes: Record<string, string> = {
  '2.5.4.3': 'commonName',
  '2.5.4.4': 'surname',
  '2.5.4.5': 'serialNumber',
  '2.5.4.6': 'country',
  '2.5.4.7': 'locality',
  '2.5.4.8': 'stateOrProvince',
  '2.5.4.10': 'organization',
  '2.5.4.11': 'organizationalUnit',
  '2.5.4.12': 'title',
  '2.5.4.42': 'givenName',
  '0.9.2342.19200300.100.1.1': 'userId',
  '0.9.2342.19200300.100.1.25': 'domainComponent',
  '1.2.840.113549.1.9.1': 'emailAddress'
};

export function normalizeIssueSubjectType(value: string) {
  const name = value.trim().replace(/^OID\./i, '');
  const normalized = name.replace(/[\s_-]/g, '').toLowerCase();
  if (/^\d+\./.test(name) && oidTypes[name]) return oidTypes[name];
  if (normalized === 'sn' || normalized === '序列号(sn)') return 'serialNumber';
  if (normalized === 'stateorprovincename' || normalized === 'state') return 'stateOrProvince';
  if (normalized === 'localityname') return 'locality';
  if (normalized === 'email') return 'emailAddress';
  return Object.entries(typeMapping).find(([type, meta]) => type.toLowerCase() === normalized || meta.key.toLowerCase() === normalized)?.[0] ?? name;
}

export function readIssueSubjectConstraints<T extends ProfileRdn>(configuration: T[] | { rdns?: T[] } | undefined): T[] {
  const rdns = Array.isArray(configuration) ? configuration : configuration?.rdns;
  return Array.isArray(rdns) ? rdns : [];
}

type StoredSubject = { type: NonNullable<ProfileRdn['type']>; value: string };

function profileSubjectType(type: ProfileRdn['type']) {
  return normalizeIssueSubjectType(typeof type === 'string' ? type : type?.oid || type?.description || type?.name || '');
}

export function buildIssueSubjectItems(
  configuration: ProfileRdn[] | { rdns?: ProfileRdn[] } | undefined, subject?: string | null, stored?: StoredSubject[]
) {
  const rdns = readIssueSubjectConstraints(configuration);
  const values = new Map<string, { value: string; sourceIndex?: number; originalType?: StoredSubject['type'] }[]>();
  for (const rdn of subject?.match(/(?:\\.|[^\\,+])+/g) ?? []) {
    const index = rdn.indexOf('=');
    if (index < 1) continue;
    const key = normalizeIssueSubjectType(rdn.slice(0, index));
    const value = rdn
      .slice(index + 1)
      .trim()
      .replace(/\\([,+"<>;=\\#])/g, '$1');
    const entries = values.get(key) ?? [];
    entries.push({ value });
    values.set(key, entries);
  }
  stored?.forEach((field, sourceIndex) => {
    const type = profileSubjectType(field.type);
    const entries = values.get(type) ?? [];
    entries.push({ value: field.value, sourceIndex, originalType: field.type });
    values.set(type, entries);
  });
  const items: SubjectItem[] = [];
  for (const rdn of rdns) {
    const type = profileSubjectType(rdn.type);
    if (!type || rdn.maxOccurs === 0) continue;
    const existing = values.get(type) ?? [];
    const minimum = rdn.minOccurs ?? 1;
    const maxOccurs = rdn.maxOccurs ?? 1;
    const capacity = Math.min(Math.max(1, minimum), maxOccurs);
    const count = stored ? Math.max(capacity, existing.length) : Math.min(Math.max(capacity, existing.length), maxOccurs);
    for (let i = 0; i < count; i++) {
      const field = existing[i];
      items.push({
        type, value: rdn.value ?? field?.value ?? (stored ? '' : rdn.defaultValue ?? ''),
        minOccurs: i < minimum ? 1 : 0, minimumCount: minimum, maxOccurs, regex: rdn.regex,
        fixedValue: rdn.value, originalType: field?.originalType ?? rdn.type, sourceIndex: field?.sourceIndex
      });
    }
  }
  return items;
}

export function findInvalidSubjectOccurrence(items: SubjectItem[]) {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (item.value?.trim()) counts.set(item.type, (counts.get(item.type) ?? 0) + 1);
  }
  return items.find((item) => {
    const count = counts.get(item.type) ?? 0;
    return count < (item.minimumCount ?? 1) || count > (item.maxOccurs ?? 1);
  })?.type;
}

export function formatIssueSubject(items: SubjectItem[]) {
  return items
    .filter((item) => item.value?.trim())
    .map((item) => {
      const value = item.value!.trim().replace(/([,+"<>;=\\]|^#)/g, '\\$1');
      return `${typeMapping[item.type]?.key || item.type}=${value}`;
    })
    .join(',');
}

const { ASN1HEX, b64tohex, X509 } = jsrsasign as unknown as {
  ASN1HEX: { getTLVbyList(hex: string, start: number, indexes: number[], tag: string): string | null };
  b64tohex(base64: string): string;
  X509: new () => { getX500Name(hex: string): { array: { type: string; value: string }[][] } };
};

export function readIssueCsrSubject(csr: string) {
  const base64 = csr.trim()
    .replace(/-----BEGIN (?:NEW )?CERTIFICATE REQUEST-----|-----END (?:NEW )?CERTIFICATE REQUEST-----/g, '')
    .replace(/\s/g, '');
  if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new Error('CSR 格式不正确');
  const hex = b64tohex(base64);
  if (!ASN1HEX.getTLVbyList(hex, 0, [0, 0], '02') || !ASN1HEX.getTLVbyList(hex, 0, [0, 2], '30')
      || !ASN1HEX.getTLVbyList(hex, 0, [2], '03')) throw new Error('CSR 格式不正确');
  const subject = ASN1HEX.getTLVbyList(hex, 0, [0, 1], '30');
  if (!subject) throw new Error('CSR 格式不正确');
  return new X509().getX500Name(subject).array
    .map((rdn) => rdn.map(({ type, value }) => `${type}=${value.replace(/([,+"<>;=\\]|^#)/g, '\\$1')}`).join('+'))
    .join(',');
}
