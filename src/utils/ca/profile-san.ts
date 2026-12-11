export const subjectAltNameModeOptions = [
  { value: 'rfc822Name', label: '电子邮件地址' },
  { value: 'DNSName', label: 'DNS 名称' },
  { value: 'directoryName', label: '目录名称' },
  { value: 'ediPartyName', label: 'EDI参与方名称' },
  { value: 'uniformResourceIdentifier', label: 'URI' },
  { value: 'IPAddress', label: 'IP地址' },
  { value: 'registeredID', label: '注册ID' }
];

export function normalizeSubjectAltNameMode(mode: string): string {
  switch (mode?.toLowerCase()) {
    case 'rfc822name':
      return 'rfc822Name';
    case 'dnsname':
      return 'DNSName';
    case 'ipaddress':
      return 'IPAddress';
    default:
      return mode;
  }
}

export function normalizeSubjectAltNameModes(modes?: string[]): string[] {
  return Array.isArray(modes) ? [...new Set(modes.map(normalizeSubjectAltNameMode))] : [];
}

export function subjectAltNameModeLabel(mode: string): string {
  const value = normalizeSubjectAltNameMode(mode);
  return subjectAltNameModeOptions.find((option) => option.value === value)?.label ?? mode;
}
