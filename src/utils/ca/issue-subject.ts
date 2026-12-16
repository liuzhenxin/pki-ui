import { ASN1HEX, b64tohex, hextoutf8 } from 'jsrsasign';
import { sortSubjectItems, typeMapping, type SubjectItem } from '@/components/CertSubject/index.vue';
import {
  formatSubjectTypeLabel,
  getSubjectTypeDisplay,
  getSubjectTypeOid,
  getSubjectTypeValue,
  orderGenericSubCaRdns,
  type SubjectFieldType
} from './profile-subject';

const DOMAIN_COMPONENT_OID = '0.9.2342.19200300.100.1.25';

interface ProfileRdn {
  type?: SubjectFieldType;
  minOccurs?: number;
  maxOccurs?: number;
}

type ProfileSubject = ProfileRdn[] | { rdns?: ProfileRdn[] } | undefined;

function getProfileRdns(subject: ProfileSubject) {
  const rdns = Array.isArray(subject) ? subject : subject?.rdns;
  return Array.isArray(rdns) ? rdns : [];
}

export function buildCaIssueSubjectItems(subject: ProfileSubject, genericSubCa = false): SubjectItem[] {
  const rdns = getProfileRdns(subject);
  const ordered = genericSubCa ? orderGenericSubCaRdns(rdns) : rdns;
  const items: SubjectItem[] = [];
  for (const rdn of ordered) {
    const type = getSubjectTypeValue(rdn.type);
    if (!type) continue;

    const label = formatSubjectTypeLabel(getSubjectTypeDisplay(rdn.type));
    const { minOccurs, maxOccurs } = rdn;
    const count = Math.max(1, minOccurs ?? 1);
    for (let i = 0; i < count; i++) {
      items.push({ type, label, value: '', minOccurs, maxOccurs });
    }
  }
  return genericSubCa ? items.reverse() : items;
}

export function formatCaIssueSubject(items: SubjectItem[], windowsSubjectOrder = false): string {
  const ordered = windowsSubjectOrder ? items.slice().reverse() : items;
  return ordered
    .flatMap(({ type, value }) => {
      if (!value?.trim()) return [];
      const key = typeMapping[type]?.key || getSubjectTypeOid(type) || type;
      const escaped = value.replace(/([,+"<>;=\\]|^#)/g, '\\$1').replace(/^ +| +$/g, (spaces) => spaces.replace(/ /g, '\\ '));
      return [`${key}=${escaped}`];
    })
    .join(',');
}

export function formatEndEntityIssueSubject(items: SubjectItem[]): string {
  return formatCaIssueSubject(sortSubjectItems(items.slice()), true);
}

export function formatRootCaSubject(items: SubjectItem[]): string {
  return formatCaIssueSubject(items, true);
}

export function getCaCsrDcValues(csrBase64: string): string[] {
  const hex = b64tohex(csrBase64);
  if (!hex.startsWith('30') || !ASN1HEX.isASN1HEX(hex)) throw new Error('无法读取 CSR 主题');
  const fields = ASN1HEX.getChildIdx(hex, 0);
  if (fields.length !== 3 || fields.map((index: number) => hex.slice(index, index + 2)).join('') !== '303003') {
    throw new Error('无法读取 CSR 主题');
  }
  const subject = ASN1HEX.getTLVbyList(hex, 0, [0, 1], '30');
  if (!subject) throw new Error('无法读取 CSR 主题');
  if (subject === '3000') return [];

  return ASN1HEX.getChildIdx(subject, 0).flatMap((rdn: number) =>
    ASN1HEX.getChildIdx(subject, rdn).flatMap((attribute: number) => {
      const [oid, value] = ASN1HEX.getChildIdx(subject, attribute);
      return ASN1HEX.getOID(subject, oid) === DOMAIN_COMPONENT_OID ? [hextoutf8(ASN1HEX.getV(subject, value))] : [];
    })
  );
}

export function getCaCsrDcLimitMessage(count: number, subjects: ProfileSubject[]): string {
  const limits = subjects.flatMap((subject) =>
    getProfileRdns(subject)
      .filter((rdn) => getSubjectTypeValue(rdn.type) === 'domainComponent' && rdn.maxOccurs != null)
      .map((rdn) => rdn.maxOccurs!)
  );
  const max = Math.min(...limits);
  return count > max ? `CSR 中有 ${count} 个 DC，模板最多允许 ${max} 个` : '';
}
