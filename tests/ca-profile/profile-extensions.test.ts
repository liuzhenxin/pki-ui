import { describe, it, expect } from 'vitest';
import { getProfileExtensionType, readSettings, writeSettings, validateSettings, validOid, validateName } from '@/utils/ca/profile-extensions';

describe('CA 扩展配置', () => {
  it.each([
    ['IssuerAltName', 'IssuerAlternativeName'],
    ['SMIMECapatibilities', 'SMIMECapabilities'],
    ['2.5.29.30', 'NameConstraints'],
    [{ oid: '1.3.6.1.5.5.7.1.24', description: 'custom' }, 'TLSFeature'],
    [{ name: 'key_usage' }, 'KeyUsage']
  ])('识别扩展 %j', (source, expected) => expect(getProfileExtensionType(source)).toBe(expected));
  it('保留旧算法参数形式及未知属性，编辑整数时仅替换该项的参数', () => {
    const config = {
      smimeCapabilities: {
        capabilities: [
          { capabilityId: '1.2.3.4', parameter: 64 },
          {
            capabilityId: { oid: '1.2.3.5', description: '自定义' },
            parameter: { binary: { encoding: 'base64', value: 'AQI=', description: '原始字节' } }
          },
          { capabilityId: { oid: '1.2.3.6' }, parameter: { integer: 128 } }
        ]
      }
    };
    const settings = readSettings('SMIMECapabilities', config);
    const saved = structuredClone(config);
    writeSettings(saved, 'SMIMECapabilities', settings);
    expect(saved).toEqual(config);
    settings.capabilities![2].value = '256';
    writeSettings(saved, 'SMIMECapabilities', settings);
    expect(saved.smimeCapabilities.capabilities.slice(0, 2)).toEqual(config.smimeCapabilities.capabilities.slice(0, 2));
    expect(saved.smimeCapabilities.capabilities[2].parameter).toEqual({ integer: 256 });
  });
  it('区分允许与排除的名称范围，模板约束禁止请求覆盖', () => {
    const config = {
      nameConstraints: { permittedSubtrees: [{ type: 'dnsName', value: 'example.org' }], excludedSubtrees: [{ ipAddress: '192.0.2.0/24' }] }
    };
    const settings = readSettings('NameConstraints', config);
    const saved = {};
    writeSettings(saved, 'NameConstraints', settings);
    expect(saved).toEqual({
      inRequest: 'forbidden',
      nameConstraints: { permittedSubtrees: [{ dnsName: 'example.org' }], excludedSubtrees: config.nameConstraints.excludedSubtrees }
    });
  });
  it('旧模板从请求读取名称约束时不改成固定值', () => {
    const config = { inRequest: 'required' };
    writeSettings(config, 'NameConstraints', readSettings('NameConstraints', config));
    expect(JSON.stringify(config)).toBe('{"inRequest":"required"}');
  });
  it('拦截错误的备用名称值，并保留没有地址配置的旧 AIA', () => {
    expect(validateName({ type: 'otherName', value: '1.2.3.4=alice' })).toBeUndefined();
    expect(validateName({ type: 'otherName', value: 'alice' })).toBeTruthy();
    expect(validateName({ type: 'registeredID', value: '3.4.5' })).toBeTruthy();
    expect(validateName({ type: 'x400Address', value: 'AQI=' })).toBeTruthy();
    const saved = { type: 'AuthorityInfoAccess' };
    writeSettings(saved, saved.type, readSettings(saved.type, saved));
    expect(saved).toEqual({ type: 'AuthorityInfoAccess' });
  });

  it('校验 ID、空配置、算法参数和越界功能编号', () => {
    expect(validOid('1.40.1')).toBe(false);
    expect(validOid('2.5.29.32.0')).toBe(true);
    expect(validateSettings('AuthorityInfoAccess', { includeCaIssuers: false, includeOcsp: false })).toBeTruthy();
    expect(validateSettings('NameConstraints', { permittedSubtrees: [{ type: 'ipAddress', value: '192.0.2.0' }] })).toBeTruthy();
    expect(validateSettings('TLSFeature', { features: ['5', '5'] })).toBeTruthy();
    expect(validateSettings('TLSFeature', { features: ['65536'] })).toBeTruthy();
    expect(validateSettings('SMIMECapabilities', { capabilities: [{ oid: '1.2.3.4', kind: 'binary', value: '**' }] })).toBeTruthy();
  });
});
