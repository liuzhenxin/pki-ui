import { subjectAltNameModeOptions } from './profile-san';

export const nameOptions = [...subjectAltNameModeOptions, { value: 'otherName', label: '其他名称' }, { value: 'x400Address', label: 'X.400 地址' }];
export const nameHints: Record<string, string> = {
  otherName: 'OID=文本，例如 1.2.3.4=Alice',
  ediPartyName: '输入 EDI 参与方名称',
  x400Address: 'ORAddress 的 DER 编码（Base64）',
  directoryName: '例如 CN=Example,O=Example',
  registeredID: '例如 1.2.3.4',
  uniformResourceIdentifier: '例如 https://example.org',
  IPAddress: '例如 192.0.2.1',
  rfc822Name: '例如 user@example.org',
  DNSName: '例如 example.org'
};
export const constraintTypes = [
  { value: 'dnsName', label: 'DNS 名称', hint: 'example.org' },
  { value: 'rfc822Name', label: '电子邮件地址', hint: 'example.org' },
  { value: 'ipAddress', label: 'IP 地址段', hint: '192.0.2.0/24' },
  { value: 'directoryName', label: '目录名称', hint: 'O=Example,C=CN' },
  { value: 'uri', label: 'URI 主机名', hint: '.example.org' }
];
export const smimeAlgorithms = [
  { value: '2.16.840.1.101.3.4.1.42', label: 'AES-256-CBC' },
  { value: '2.16.840.1.101.3.4.1.22', label: 'AES-192-CBC' },
  { value: '2.16.840.1.101.3.4.1.2', label: 'AES-128-CBC' },
  { value: '1.2.840.113549.3.7', label: 'DES-EDE3-CBC' },
  { value: '1.2.840.113549.3.2', label: 'RC2-CBC' }
];
export const requestTypes = ['KeyUsage', 'ExtendedKeyUsage', 'SubjectAlternativeName'];
export const settingsTypes = ['AuthorityInfoAccess', 'TLSFeature', 'SMIMECapabilities', 'IssuerAlternativeName', 'NameConstraints'];
export const subtreeKeys = ['permittedSubtrees', 'excludedSubtrees'] as const;

type Name = { type: string; value: string };
type Capability = { oid: string; kind: string; value: string; original?: any };
export interface ExtensionSettings {
  includeCaIssuers?: boolean;
  includeOcsp?: boolean;
  features?: string[];
  capabilities?: Capability[];
  names?: Name[];
  permittedSubtrees?: Name[];
  excludedSubtrees?: Name[];
}

export function newCapability(): Capability {
  return { oid: '', kind: 'none', value: '' };
}

function readCapability(item: any): Capability {
  const parameter = item.parameter;
  const oid = item.capabilityId?.oid ?? item.capabilityId;
  const integer = typeof parameter === 'number' ? parameter : parameter?.integer;
  return {
    oid,
    kind: integer != null ? 'integer' : parameter?.binary ? 'binary' : 'none',
    value: integer != null ? String(integer) : (parameter?.binary?.value ?? ''),
    original: item
  };
}

function readSubtrees(items: any[] = []): Name[] {
  return items.map((item) => {
    if (item.type) return { ...item };
    const type = Object.keys(item).find((key) => item[key] != null) ?? 'dnsName';
    return { type, value: item[type] ?? '' };
  });
}

export function readSettings(type: string, raw?: any): ExtensionSettings {
  switch (type) {
    case 'AuthorityInfoAccess':
      return {
        includeCaIssuers: raw ? !!raw.authorityInfoAccess?.includeCaIssuers : true,
        includeOcsp: raw ? !!raw.authorityInfoAccess?.includeOcsp : true
      };
    case 'TLSFeature':
      return { features: (raw?.tlsFeature?.features ?? []).map(String) };
    case 'SMIMECapabilities':
      return { capabilities: raw?.smimeCapabilities?.capabilities?.map(readCapability) ?? [newCapability()] };
    case 'IssuerAlternativeName':
      return { names: raw?.issuerAltName?.names?.map((name: Name) => ({ ...name })) ?? [] };
    case 'NameConstraints':
      return {
        permittedSubtrees: readSubtrees(raw?.nameConstraints?.permittedSubtrees),
        excludedSubtrees: readSubtrees(raw?.nameConstraints?.excludedSubtrees)
      };
    default:
      return {};
  }
}

function serializeCapability(item: Capability) {
  const previous = item.original && readCapability(item.original);
  if (previous && previous.oid === item.oid && previous.kind === item.kind && previous.value === item.value) return item.original;
  const description = smimeAlgorithms.find((option) => option.value === item.oid)?.label;
  const capabilityId = previous?.oid === item.oid ? item.original.capabilityId : { oid: item.oid, description };
  let parameter;
  if (item.kind === 'integer') parameter = { integer: Number(item.value) };
  if (item.kind === 'binary') {
    parameter =
      previous?.kind === 'binary' && previous.value === item.value ? item.original.parameter : { binary: { value: item.value, encoding: 'base64' } };
  }
  return { ...item.original, capabilityId, parameter };
}

export function writeSettings(config: any, type: string, settings: ExtensionSettings) {
  switch (type) {
    case 'AuthorityInfoAccess':
      if (!config.authorityInfoAccess && !settings.includeOcsp && !settings.includeCaIssuers) break;
      config.authorityInfoAccess = { ...config.authorityInfoAccess, includeOcsp: settings.includeOcsp, includeCaIssuers: settings.includeCaIssuers };
      break;
    case 'TLSFeature':
      config.tlsFeature = { ...config.tlsFeature, features: settings.features?.map(Number) };
      break;
    case 'SMIMECapabilities':
      config.smimeCapabilities = { ...config.smimeCapabilities, capabilities: settings.capabilities?.map(serializeCapability) };
      break;
    case 'IssuerAlternativeName':
      config.issuerAltName = settings.names?.length ? { ...config.issuerAltName, names: settings.names } : undefined;
      break;
    case 'NameConstraints': {
      if (!settings.permittedSubtrees?.length && !settings.excludedSubtrees?.length) {
        config.nameConstraints = undefined;
        break;
      }
      const constraints = { ...config.nameConstraints };
      for (const key of subtreeKeys) {
        const items = settings[key];
        constraints[key] = items?.length ? items.map(({ type, value }) => ({ [type]: value })) : undefined;
      }
      config.nameConstraints = constraints;
      config.inRequest = 'forbidden';
    }
  }
}

export function validOid(value: string) {
  return !!value && value.length <= 128 && /^(?:[01]\.(?:[0-9]|[1-3][0-9])|2\.(?:0|[1-9]\d*))(?:\.(?:0|[1-9]\d*))*$/.test(value);
}

function validBase64(value: string) {
  try {
    return !!value && btoa(atob(value)) === value;
  } catch {
    return false;
  }
}

export function validateName(name: Name) {
  if (!name.value?.trim()) return '请填写备用名称';
  const kind = name.type.toLowerCase();
  if (kind === 'othername') {
    const split = name.value.indexOf('=');
    if (split < 1 || !validOid(name.value.slice(0, split)) || !name.value.slice(split + 1).trim()) return '其他名称请使用 OID=文本 格式';
  }
  if (kind === 'registeredid' && !validOid(name.value)) return '注册 ID 须为有效 OID';
  if (kind === 'x400address' && (name.value.length > 8192 || !validBase64(name.value) || atob(name.value).charCodeAt(0) !== 48))
    return 'X.400 地址须为 Base64 编码的 ORAddress';
}

export function validateSettings(type: string, settings: ExtensionSettings, original?: any) {
  switch (type) {
    case 'AuthorityInfoAccess':
      if (!settings.includeCaIssuers && !settings.includeOcsp && (!original || original.authorityInfoAccess)) return '请至少选择一种授权信息访问地址';
      break;
    case 'TLSFeature': {
      const values = settings.features ?? [];
      if (!values.length || values.some((v) => !/^(0|[1-9]\d*)$/.test(v) || Number(v) > 65535) || new Set(values).size !== values.length)
        return '请选择 TLS 功能或输入不重复的 0 至 65535 整数';
      break;
    }
    case 'SMIMECapabilities':
      if (!settings.capabilities?.length) return '请添加 S/MIME 算法';
      for (const item of settings.capabilities) {
        if (!validOid(item.oid)) return '请选择算法或填写有效的算法 OID';
        if (item.kind === 'integer' && (!/^\d+$/.test(item.value) || Number(item.value) > 2147483647)) return '算法参数必须为非负整数';
        if (
          item.kind === 'binary' &&
          !validBase64(item.value) &&
          !(item.original?.parameter?.binary?.encoding == null && item.original?.parameter?.binary?.value === item.value)
        )
          return '二进制算法参数须为 Base64';
      }
      break;
    case 'IssuerAlternativeName':
      for (const name of settings.names ?? []) {
        const error = validateName(name);
        if (error) return error;
      }
      break;
    case 'NameConstraints': {
      const names = [...(settings.permittedSubtrees ?? []), ...(settings.excludedSubtrees ?? [])];
      if (!names.length && !(original?.inRequest && original.inRequest !== 'forbidden' && !original.nameConstraints))
        return '请添加允许或排除的名称范围';
      if (names.some((item) => !item.value.trim() || (item.type === 'ipAddress' && !item.value.includes('/'))))
        return '请填写名称范围，IP 地址须包含网络掩码';
    }
  }
}

// 扩展类型的 OID 映射
export const extensionTypeOIDMap: Record<string, { oid: string; description: string }> = {
  'BasicConstraints': { oid: '2.5.29.19', description: 'basicConstraints' },
  'KeyUsage': { oid: '2.5.29.15', description: 'keyUsage' },
  'ExtendedKeyUsage': { oid: '2.5.29.37', description: 'extendedKeyUsage' },
  'SubjectKeyIdentifier': { oid: '2.5.29.14', description: 'subjectKeyIdentifier' },
  'AuthorityKeyIdentifier': { oid: '2.5.29.35', description: 'authorityKeyIdentifier' },
  'CRLDistributionPoints': { oid: '2.5.29.31', description: 'cRLDistributionPoints' },
  'AuthorityInfoAccess': { oid: '1.3.6.1.5.5.7.1.1', description: 'authorityInfoAccess' },
  'SubjectAlternativeName': { oid: '2.5.29.17', description: 'subjectAlternativeName' },
  'IssuerAlternativeName': { oid: '2.5.29.18', description: 'issuerAlternativeName' },
  'CertificatePolicies': { oid: '2.5.29.32', description: 'certificatePolicies' },
  'FreshestCRL': { oid: '2.5.29.46', description: 'freshestCRL' },
  'OCSPNoCheck': { oid: '1.3.6.1.5.5.7.48.1.5', description: 'pkix-ocsp-nocheck' },
  'NameConstraints': { oid: '2.5.29.30', description: 'nameConstraints' },
  'TLSFeature': { oid: '1.3.6.1.5.5.7.1.24', description: 'tlsFeature' },
  'SMIMECapabilities': { oid: '1.2.840.113549.1.9.15', description: 'smimeCapabilities' }
};

export function getProfileExtensionType(rawType?: string | { oid?: string; name?: string; description?: string }) {
  const oid = typeof rawType === 'object' ? rawType?.oid : undefined;
  const name = typeof rawType === 'string' ? rawType : rawType?.description || rawType?.name || '';
  const normalizedName = name.replace(/[-_\s]/g, '').toLowerCase();
  if (!oid && normalizedName === 'smimecapatibilities') return 'SMIMECapabilities';
  if (!oid && normalizedName === 'issueraltname') return 'IssuerAlternativeName';
  if (!oid && normalizedName === 'subjectaltname') return 'SubjectAlternativeName';
  const entries = Object.entries(extensionTypeOIDMap);
  const match = oid
    ? entries.find(([, extension]) => extension.oid === oid)
    : entries.find(
        ([type, extension]) =>
          extension.oid === name ||
          type.toLowerCase() === normalizedName ||
          extension.description.replace(/[-_\s]/g, '').toLowerCase() === normalizedName
      );
  return match?.[0] || name || oid || '';
}
