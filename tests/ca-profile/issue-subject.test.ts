// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import CertSubject from '@/components/CertSubject/index.vue';
import {
  buildCaIssueSubjectItems,
  formatCaIssueSubject,
  formatEndEntityIssueSubject,
  formatRootCaSubject,
  getCaCsrDcLimitMessage,
  getCaCsrDcValues
} from '@/utils/ca/issue-subject';
import { csrWithThreeDc } from './fixtures/csr';

const rdns = [
  { type: { oid: '2.5.4.3' } },
  { type: 'O' },
  { type: { oid: '2.5.4.6', description: 'CN' } },
  { type: '2.5.4.97' },
  { type: { oid: '1.3.6.1.4.1.99999.1', description: '企业内部编号' }, minOccurs: 2, maxOccurs: 3 },
  { type: { oid: '1.3.6.1.4.1.99999.2' }, minOccurs: 0 },
  { type: null }
];

describe('CA issuance subject mapping', () => {
  it.each([{ subject: rdns }, { subject: { rdns } }])('renders OID names and retains the matching DN keys', ({ subject }) => {
    const items = buildCaIssueSubjectItems(subject);
    const wrapper = mount(CertSubject, {
      props: { modelValue: items },
      global: {
        stubs: {
          ElFormItem: { props: ['label'], template: '<label>{{ label }}<slot /></label>' },
          ElInput: true,
          ElSelect: { template: '<select />' },
          ElOption: true,
          ElButton: true
        }
      }
    });

    expect(wrapper.findAll('label').map((label) => label.text())).toEqual([
      '通用名称(CN)',
      '组织(O)',
      '国家(C)',
      '组织标识符 (2.5.4.97)',
      '企业内部编号 (1.3.6.1.4.1.99999.1)',
      '企业内部编号 (1.3.6.1.4.1.99999.1)',
      '1.3.6.1.4.1.99999.2'
    ]);
    expect(wrapper.find('select').exists()).toBe(true);
    expect(items[4]).toMatchObject({ minOccurs: 2, maxOccurs: 3 });

    const values = ['Alice', 'Example', 'CN', 'ORG-001', 'ABC', 'DEF'];
    values.forEach((value, index) => (items[index].value = value));
    expect(formatCaIssueSubject(items)).toBe('CN=Alice,O=Example,C=CN,2.5.4.97=ORG-001,1.3.6.1.4.1.99999.1=ABC,1.3.6.1.4.1.99999.1=DEF');
  });

  it('converts Windows root form order to DER without changing the form values', () => {
    const items = [
      { type: 'commonName', value: '#Root+QA' },
      { type: 'organizationalUnit', value: 'PKI' },
      { type: 'organization', value: 'Example, Inc.' },
      { type: 'domainComponent', value: 'FAW-VW' },
      { type: 'domainComponent', value: 'IN' },
      { type: 'country', value: 'CN' }
    ];
    expect(formatRootCaSubject(items)).toBe('C=CN,DC=IN,DC=FAW-VW,O=Example\\, Inc.,OU=PKI,CN=\\#Root\\+QA');
    expect(items.map(({ value }) => value)).toEqual(['#Root+QA', 'PKI', 'Example, Inc.', 'FAW-VW', 'IN', 'CN']);
  });

  it('displays a legacy generic SubCA in Windows order and restores DER order for the request', () => {
    const items = buildCaIssueSubjectItems(
      [{ type: 'C' }, { type: 'O' }, { type: 'OU' }, { type: 'DC', minOccurs: 2, maxOccurs: 2 }, { type: 'CN' }],
      true
    );
    expect(items.map(({ type }) => type)).toEqual([
      'commonName',
      'organizationalUnit',
      'organization',
      'domainComponent',
      'domainComponent',
      'country'
    ]);
    const values = ['Sub CA', 'PKI', 'Example', 'FAW-VW', 'IN', 'CN'];
    values.forEach((value, index) => (items[index].value = value));
    expect(formatCaIssueSubject(items, true)).toBe('C=CN,DC=IN,DC=FAW-VW,O=Example,OU=PKI,CN=Sub CA');
  });

  it('keeps the template field order and escapes values when creating a subject', () => {
    const items = buildCaIssueSubjectItems([{ type: 'O' }, { type: 'DC', minOccurs: 2, maxOccurs: 2 }, { type: 'CN' }, { type: 'OU', minOccurs: 0 }]);
    expect(items.map(({ type }) => type)).toEqual(['organization', 'domainComponent', 'domainComponent', 'commonName', 'organizationalUnit']);
    ['Example, Inc.', 'IN', 'FAW-VW', '#Alice+QA'].forEach((value, index) => (items[index].value = value));
    expect(formatCaIssueSubject(items)).toBe('O=Example\\, Inc.,DC=IN,DC=FAW-VW,CN=\\#Alice\\+QA');
  });

  it('encodes form subjects for Windows display without reordering the template fields', () => {
    const items = buildCaIssueSubjectItems([{ type: 'CN' }, { type: 'O' }, { type: 'OU', minOccurs: 2 }, { type: 'C' }, { type: 'DC' }]);
    const values = ['#Alice+QA', 'Example, Inc.', 'QA', 'Operations', 'CN', ''];
    values.forEach((value, index) => (items[index].value = value));

    expect(formatEndEntityIssueSubject(items)).toBe('C=CN,O=Example\\, Inc.,OU=Operations,OU=QA,CN=\\#Alice\\+QA');
    expect(items.map(({ value }) => value)).toEqual(values);
  });
});

describe('repeated CA issuance subject fields', () => {
  it.each([
    { abbreviation: 'DC', minimum: 0, firstValue: '', secondValue: 'example', subject: 'DC=example,CN=Alice' },
    { abbreviation: 'DC', minimum: 0, firstValue: 'dev', secondValue: 'example', subject: 'DC=dev,DC=example,CN=Alice' },
    { abbreviation: 'OU', minimum: 1, firstValue: 'QA', secondValue: 'Security', subject: 'OU=QA,OU=Security,CN=Alice' }
  ])('adds optional $abbreviation fields up to the template limit (min=$minimum, first="$firstValue")', async (testCase) => {
    const { abbreviation, minimum, firstValue, secondValue, subject } = testCase;
    const items = buildCaIssueSubjectItems([{ type: abbreviation, minOccurs: minimum, maxOccurs: 2 }, { type: 'CN' }]);
    items[0].value = firstValue;
    items[1].value = 'Alice';
    const wrapper = mount(CertSubject, {
      props: { modelValue: items, editableOccurrences: true },
      global: {
        stubs: {
          ElFormItem: { template: '<div><slot /></div>' },
          ElInput: true,
          ElButton: { template: '<button><slot /></button>' },
          ElSelect: true,
          ElOption: true
        }
      }
    });

    const findButton = (label: string) => wrapper.findAll('button').find((button) => button.text() === label)!;
    const click = (label: string) => findButton(label).trigger('click');
    expect(wrapper.findAll('el-input-stub')).toHaveLength(2);
    await click(`添加 ${abbreviation}`);
    const [added] = wrapper.emitted('update:modelValue')![0] as [typeof items];
    expect(added[1]).toMatchObject({ minOccurs: 0, maxOccurs: 2, value: '' });
    added[1].value = secondValue;
    await wrapper.setProps({ modelValue: added });
    expect(wrapper.findAll('el-input-stub')).toHaveLength(3);
    expect(findButton(`添加 ${abbreviation}`).attributes('disabled')).toBeDefined();
    expect(formatCaIssueSubject(added)).toBe(subject);

    await click(`删除此 ${abbreviation}`);
    const [removed] = wrapper.emitted('update:modelValue')![1] as [typeof items];
    expect(removed).toEqual(items);
    await wrapper.setProps({ modelValue: removed });
    expect(wrapper.findAll('el-input-stub')).toHaveLength(2);
    expect(findButton(`添加 ${abbreviation}`).attributes('disabled')).toBeUndefined();
  });

  it('omits whitespace-only optional DC values', () => {
    const items = buildCaIssueSubjectItems([{ type: 'DC', minOccurs: 0, maxOccurs: 2 }]);
    items[0].value = '   ';
    expect(formatCaIssueSubject(items)).toBe('');
  });
});

describe('CA CSR domain components', () => {
  const body = csrWithThreeDc.split('\n').slice(1, -1).join('');
  const subject = { rdns: [{ type: { oid: '0.9.2342.19200300.100.1.25' }, minOccurs: 0, maxOccurs: 2 }] };

  it('reads repeated DC values in subject order and reports the template limit', () => {
    const values = getCaCsrDcValues(body);
    expect(values).toEqual(['dev', 'example', 'org']);
    expect(getCaCsrDcLimitMessage(values.length, [subject])).toBe('CSR 中有 3 个 DC，模板最多允许 2 个');
    expect(getCaCsrDcLimitMessage(2, [subject])).toBe('');
    expect(getCaCsrDcLimitMessage(3, [{ rdns: [{ type: 'DC', maxOccurs: 3 }] }, subject])).toBe('CSR 中有 3 个 DC，模板最多允许 2 个');
    expect(getCaCsrDcLimitMessage(3, [undefined])).toBe('');
  });

  it('rejects data that has no CSR subject', () => {
    expect(() => getCaCsrDcValues('dGVzdA==')).toThrow('无法读取 CSR 主题');
  });
});
