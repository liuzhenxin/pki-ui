export const fixedExtensionTypes = [
  { value: 'UTF8', label: 'UTF8String', placeholder: '输入文本' },
  { value: 'INTEGER', label: 'INTEGER', placeholder: '输入十进制整数' },
  { value: 'OCTETSTRING', label: 'OCTET STRING', placeholder: '输入标准 Base64' }
] as const;

const privateOid = /^1\.3\.6\.1\.4\.1\.([1-9][0-9]{0,9})(?:\.(?:0|[1-9][0-9]*))+$/;

export function validateFixedExtension(oid: string, name: string, type: string, value: string) {
  const oidMatch = privateOid.exec(oid);
  if (oid.length > 128 || !oidMatch || Number(oidMatch[1]) >= 4294967295) {
    return '请输入组织有权分配的私有企业 OID';
  }
  if (!name || name.length > 100) {
    return '扩展名称须为 1 至 100 个字符';
  }
  if (typeof value !== 'string' || !value.trim()) {
    return '请输入模板固定值';
  }
  switch (type) {
    case 'UTF8':
      return new TextEncoder().encode(value).length > 1024 ? '文本不能超过 1024 个 UTF-8 字节' : undefined;
    case 'INTEGER':
      return !/^-?(?:0|[1-9][0-9]{0,127})$/.test(value) ? '请输入不超过 128 位的十进制整数' : undefined;
    case 'OCTETSTRING': {
      if (value.length > 1368) {
        return 'Base64 解码后不能超过 1024 字节';
      }
      try {
        const decoded = atob(value);
        if (btoa(decoded) === value && decoded.length <= 1024) {
          return undefined;
        }
      } catch {
        // 交由下面的提示处理。
      }
      return '请输入标准 Base64，解码后不能超过 1024 字节';
    }
    default:
      return '请选择扩展值类型';
  }
}
