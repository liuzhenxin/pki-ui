// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { ElForm, ElFormItem, ElMessage } from 'element-plus';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProfileForm from '@/views/ca/profile/form.vue';
import { getProfile, listProfile, modifyProfile, saveProfile } from '@/api/ca/profile';

const router = vi.hoisted(() => ({ back: vi.fn() }));
const route = vi.hoisted(() => ({ query: { id: '10' as string | undefined } }));
vi.mock('vue-router', () => ({ useRouter: () => router, useRoute: () => route }));
vi.mock('@/api/ca/profile', () => ({ getProfile: vi.fn(), listProfile: vi.fn(), modifyProfile: vi.fn(), saveProfile: vi.fn() }));
vi.mock('element-plus', async (original) => ({
  ...(await original<typeof import('element-plus')>()),
  ElMessage: { error: vi.fn(), success: vi.fn(), warning: vi.fn() }
}));

const slotStub = { template: '<div><slot name="header" /><slot name="title" /><slot /></div>' };
const Select = defineComponent({
  props: ['modelValue', 'disabled'],
  emits: ['update:modelValue', 'change'],
  setup(props, { slots, emit }) {
    return () =>
      h(
        'select',
        {
          value: props.modelValue,
          disabled: props.disabled,
          onChange: (event: Event) => {
            const value = (event.target as HTMLSelectElement).value;
            emit('update:modelValue', value);
            emit('change', value);
          }
        },
        slots.default?.()
      );
  }
});
const NumberInput = defineComponent({
  props: ['modelValue', 'min', 'max', 'precision'],
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () =>
      h('input', {
        type: 'number',
        value: props.modelValue ?? '',
        min: props.min,
        max: props.max,
        onInput: (event: Event) => {
          const value = (event.target as HTMLInputElement).value;
          emit('update:modelValue', value === '' ? undefined : Number(value));
        }
      });
  }
});
const Checkbox = defineComponent({
  props: { modelValue: Boolean, disabled: Boolean },
  emits: ['change'],
  setup(props, { slots, emit }) {
    return () =>
      h('label', [
        h('input', {
          type: 'checkbox',
          checked: props.modelValue,
          disabled: props.disabled,
          onChange: (event: Event) => emit('change', (event.target as HTMLInputElement).checked)
        }),
        slots.default?.()
      ]);
  }
});

function fixture(validity = '10y', root = false) {
  return {
    id: '10',
    name: root ? '根CA证书模板' : '电子邮件证书模板',
    type: root ? 'RootCA' : 'EndEntity',
    conf: JSON.stringify({
      certLevel: root ? 'RootCA' : 'EndEntity',
      validity,
      keyAlgorithms: ['RSA-2048'],
      signatureAlgorithms: ['SHA256withRSA'],
      subject: [
        { type: { oid: '2.5.4.3', description: 'CN' }, minOccurs: 1 },
        ...(root ? [] : [{ type: { oid: '1.2.840.113549.1.9.1', description: 'emailAddress' }, minOccurs: 1 }])
      ],
      extensions: [
        {
          type: { oid: '2.5.29.15', description: 'KeyUsage' },
          keyUsage: { usages: (root ? ['keyCertSign', 'cRLSign'] : ['digitalSignature']).map((value) => ({ value, required: true })) }
        },
        ...(root
          ? []
          : [
              {
                type: { oid: '2.5.29.37', description: 'ExtendedKeyUsage' },
                extendedKeyUsage: { usages: [{ value: 'emailProtection', required: true }] }
              }
            ])
      ]
    })
  };
}

function tlsServerFixture(serverAuthRequired = true) {
  const data = fixture();
  data.name = 'TLS服务器证书模板';
  const conf = JSON.parse(data.conf);
  conf.subject.pop();
  const eku = conf.extensions.find((ext: any) => ext.type.oid === '2.5.29.37');
  eku.extendedKeyUsage.usages = [
    { value: 'serverAuth', required: serverAuthRequired },
    { value: 'clientAuth', required: false }
  ];
  data.conf = JSON.stringify(conf);
  return data;
}

let wrapper: ReturnType<typeof mount>;
async function open(data = fixture()) {
  vi.mocked(getProfile).mockResolvedValue({ data } as any);
  wrapper = mount(ProfileForm, {
    global: {
      components: { ElForm, ElFormItem },
      stubs: {
        ElCard: slotStub,
        ElRow: slotStub,
        ElCol: slotStub,
        ElTabs: slotStub,
        ElTabPane: slotStub,
        ElDescriptions: slotStub,
        ElDescriptionsItem: slotStub,
        ElSpace: slotStub,
        ElTag: slotStub,
        ElAlert: slotStub,
        ElIcon: true,
        ElDivider: true,
        ElInput: {
          props: ['modelValue'],
          emits: ['update:modelValue'],
          template: `<input :value="modelValue" @input="$emit('update:modelValue', $event.target.value)" />`
        },
        ElCheckboxGroup: true,
        ElCheckbox: Checkbox,
        ElCheckboxButton: true,
        ElEmpty: true,
        ElInputNumber: NumberInput,
        ElSelect: Select,
        ElOption: { props: ['value', 'label'], template: '<option :value="value">{{ label }}</option>' },
        ElButton: { template: '<button><slot /></button>' }
      },
      config: { warnHandler: () => {} }
    }
  });
  await flushPromises();
}
async function save() {
  vi.mocked(ElMessage.error).mockClear();
  vi.mocked(ElMessage.warning).mockClear();
  vi.mocked(ElMessage.success).mockClear();
  await wrapper
    .findAll('button')
    .find((button) => button.text() === '保存')!
    .trigger('click');
  await flushPromises();
  await vi.waitFor(() =>
    expect(
      vi.mocked(ElMessage.error).mock.calls.length + vi.mocked(ElMessage.warning).mock.calls.length + vi.mocked(ElMessage.success).mock.calls.length
    ).toBeGreaterThan(0)
  );
}
function savedConf() {
  expect(modifyProfile).toHaveBeenCalledTimes(1);
  return JSON.parse(vi.mocked(modifyProfile).mock.calls[0][0].co.conf!);
}
beforeEach(() => {
  vi.clearAllMocks();
  route.query.id = '10';
  vi.mocked(listProfile).mockResolvedValue({ data: [] } as any);
  vi.mocked(modifyProfile).mockResolvedValue({} as any);
});
afterEach(() => wrapper?.unmount());

function purposeSelect() {
  return wrapper
    .findAll('.el-form-item')
    .find((item) => item.find('.el-form-item__label').element?.textContent?.trim() === '模板用途')!
    .get('select');
}

it('initializes legacy purpose once, changes recommendations only by selection, and reopens the saved purpose after a rename', async () => {
  const data = tlsServerFixture();
  const conf = JSON.parse(data.conf);
  conf.metadata = { category: 'legacy', source: 'fixture' };
  await open({ ...data, conf: JSON.stringify(conf) });
  expect(purposeSelect().element.value).toBe('TLS_SERVER');
  const recommended = (label: string) =>
    wrapper
      .findAll('.keyusage-checkbox-item')
      .find((row) => row.text().includes(label))!
      .text()
      .includes('推荐');
  await wrapper.get('input[placeholder="请输入模板名称"]').setValue('OCSP 新名称');
  expect(purposeSelect().element.value).toBe('TLS_SERVER');
  expect(recommended('OCSP签名')).toBe(false);
  await purposeSelect().setValue('DEFAULT');
  expect(recommended('OCSP签名')).toBe(true);
  await save();
  const saved = savedConf();
  expect(saved.metadata).toMatchObject({ category: 'legacy', source: 'fixture', purpose: 'DEFAULT' });
  expect(vi.mocked(modifyProfile).mock.calls[0][0].co.name).toBe('OCSP 新名称');
  wrapper.unmount();
  await open({ ...data, name: 'OCSP 新名称', conf: JSON.stringify(saved) });
  expect(purposeSelect().element.value).toBe('DEFAULT');
  expect(recommended('OCSP签名')).toBe(true);
});

it('initializes a new preset purpose and keeps the selected purpose when typing a name', async () => {
  route.query.id = undefined;
  await open();
  await wrapper.get('select[placeholder="请选择预设模板或自定义"]').setValue('TLS客户端证书模板');
  expect(purposeSelect().element.value).toBe('TLS_CLIENT');
  await purposeSelect().setValue('TLS_ENC');
  await wrapper.get('input[placeholder="请输入模板名称"]').setValue('邮件系统设备模板');
  await wrapper
    .findAll('button')
    .find((button) => button.text() === '添加字段')!
    .trigger('click');
  await wrapper.get('.rdn-item select').setValue('commonName');
  await wrapper
    .findAll('button')
    .find((button) => button.text() === '添加扩展')!
    .trigger('click');
  await wrapper.get('.extension-item select').setValue('KeyUsage');
  await wrapper
    .findAll('.keyusage-checkbox-item')
    .find((row) => row.text().includes('密钥加密'))!
    .get('input')
    .setValue(true);
  await save();
  expect(saveProfile).toHaveBeenCalledTimes(1);
  const created = vi.mocked(saveProfile).mock.calls[0][0].co;
  expect(created.name).toBe('邮件系统设备模板');
  expect(JSON.parse(created.conf!).metadata.purpose).toBe('TLS_ENC');
});

it('uses the fixed CA purpose even when legacy metadata or the profile name suggests a different use', async () => {
  const data = fixture('10y', true);
  const conf = JSON.parse(data.conf);
  conf.metadata = { purpose: 'TLS_SERVER' };
  await open({ ...data, name: 'OCSP 根证书', conf: JSON.stringify(conf) });
  expect(purposeSelect().element.value).toBe('RootCA');
  expect(purposeSelect().element.disabled).toBe(true);
  await save();
  expect(savedConf().metadata.purpose).toBe('RootCA');
});

it('新增扩展可以上移，删除后仅剩的扩展不能再移动', async () => {
  await open(fixture('10y', true));
  const action = (index: number, label: string) =>
    wrapper
      .findAll('.extension-header')
      [index].findAll('button')
      .find((button) => button.text() === label)!;
  expect(action(0, '上移').element.disabled).toBe(true);
  expect(action(0, '下移').element.disabled).toBe(true);
  await wrapper
    .findAll('button')
    .find((button) => button.text() === '添加扩展')!
    .trigger('click');
  const added = wrapper.findAll('.extension-item')[1];
  await added.get('select').setValue('AuthorityKeyIdentifier');
  await action(1, '上移').trigger('click');
  expect(wrapper.get('.extension-item').element).toBe(added.element);
  expect(action(0, '下移').element.disabled).toBe(false);
  await save();
  expect(savedConf().extensions.map((ext: { type: string }) => ext.type)).toEqual(['AuthorityKeyIdentifier', 'KeyUsage']);

  await action(0, '删除').trigger('click');
  expect(wrapper.findAll('.extension-header')).toHaveLength(1);
  expect(wrapper.get('.extension-header').text()).toContain('密钥用法');
  expect(action(0, '上移').element.disabled).toBe(true);
  expect(action(0, '下移').element.disabled).toBe(true);
});

it('shows and saves legacy SAN mapping targets using the same names as the extension options', async () => {
  const data = fixture();
  const conf = JSON.parse(data.conf);
  conf.subjectToSubjectAltNames = ['RFC822Name', 'dNSName', 'iPAddress'].map((target) => ({ source: conf.subject[0].type, target }));
  data.conf = JSON.stringify(conf);
  await open(data);

  const selected = wrapper.findAll('.mapping-item').map((item) => item.findAll('select')[1].element.selectedOptions[0].text);
  expect(selected).toEqual(['电子邮件地址', 'DNS 名称', 'IP地址']);
  await save();
  expect(savedConf().subjectToSubjectAltNames).toEqual(
    ['rfc822Name', 'DNSName', 'IPAddress'].map((target) => ({ source: conf.subject[0].type, target }))
  );
});

describe('root CA template DN display', () => {
  it('shows the Windows order and saves the DER order with the current profile format', async () => {
    const data = fixture('50y', true);
    const conf = JSON.parse(data.conf);
    conf.keypairGeneration = 'Forbidden';
    conf.keepExtensionsOrder = true;
    conf.subject = [
      { type: 'country', minOccurs: 0 },
      { type: 'domainComponent', minOccurs: 0, maxOccurs: 2 },
      { type: 'organization', minOccurs: 0 },
      { type: 'organizationalUnit', minOccurs: 0, printableString: true },
      { type: 'commonName', minOccurs: 1 }
    ];
    conf.extensions = [
      { type: 'KeyUsage', required: true, critical: true, keyUsage: { usages: [{ required: ['keyCertSign', 'cRLSign'] }] } },
      {
        type: 'CertificatePolicies',
        required: true,
        certificatePolicies: { certificatePolicyInformations: [{ policyIdentifier: '2.5.29.32.0' }] }
      }
    ];
    data.conf = JSON.stringify(conf);
    await open(data);

    expect(wrapper.findAll('.rdn-title').map((title) => title.text())).toEqual([
      '通用名称(CN)',
      '组织单位(OU)',
      '组织(O)',
      '域名组件(DC)',
      '国家(C)'
    ]);
    await save();
    expect(savedConf()).toMatchObject({
      keypairGeneration: 'Forbidden',
      keepExtensionsOrder: true,
      subject: conf.subject,
      extensions: conf.extensions
    });

    vi.mocked(modifyProfile).mockClear();
    const moveUp = wrapper
      .findAll('.rdn-item')[1]
      .findAll('button')
      .find((button) => button.text() === '上移')!;
    await moveUp.trigger('click');
    expect(
      wrapper
        .findAll('.rdn-title')
        .slice(0, 2)
        .map((title) => title.text())
    ).toEqual(['组织单位(OU)', '通用名称(CN)']);
    await save();
    expect(savedConf().subject.map(({ type }: { type: string }) => type)).toEqual([
      'country',
      'domainComponent',
      'organization',
      'commonName',
      'organizationalUnit'
    ]);
  });
});

describe.each([
  { name: '根CA证书模板', certLevel: 'RootCA', initialPathLength: 1 },
  { name: 'SubCA证书模板', certLevel: 'SubCA', initialPathLength: 0 },
  { name: '自定义下级 CA', certLevel: 'SubCA', initialPathLength: 2 }
])('$name path length', ({ name, certLevel, initialPathLength }) => {
  function caProfile() {
    const data = fixture('50y', true);
    const conf = JSON.parse(data.conf);
    conf.certLevel = certLevel;
    conf.extensions.push({
      type: { oid: '2.5.29.19', description: 'basicConstraints' },
      required: true,
      critical: true,
      basicConstraints: { pathLen: initialPathLength }
    });
    return { ...data, name, type: certLevel, conf: JSON.stringify(conf) };
  }

  function pathLengthInput() {
    return wrapper.get<HTMLInputElement>('input[aria-label="路径长度"]');
  }

  it.each([
    ['0', { pathLen: 0 }],
    ['2', { pathLen: 2 }],
    ['', undefined]
  ])('saves the path length %j and shows the saved value after reopening', async (value, expected) => {
    const data = caProfile();
    await open(data);
    expect(pathLengthInput().element.value).toBe(String(initialPathLength));

    await pathLengthInput().setValue(value);
    await save();

    const conf = savedConf();
    const constraints = conf.extensions.find(
      ({ type }: { type: string | { oid: string } }) => type === 'BasicConstraints' || (typeof type === 'object' && type.oid === '2.5.29.19')
    );
    expect(constraints).toMatchObject({ required: true, critical: true });
    expect(constraints.basicConstraints).toEqual(expected);
    if (expected === undefined) {
      expect(constraints).not.toHaveProperty('basicConstraints');
    }
    wrapper.unmount();
    await open({ ...data, conf: JSON.stringify(conf) });
    expect(pathLengthInput().element.value).toBe(value);
  });

  it.each(['-1', '1.5', '2147483648'])('rejects the invalid path length %j', async (value) => {
    await open(caProfile());
    await pathLengthInput().setValue(value);
    await save();

    expect(ElMessage.error).toHaveBeenCalledWith('路径长度必须为 0 到 2147483647 的整数');
    expect(modifyProfile).not.toHaveBeenCalled();
  });
});

describe('editable CA maximum validity', () => {
  it('round-trips an existing 10-year email limit instead of applying the old 730-day ceiling', async () => {
    await open();
    expect(wrapper.text()).toContain('最大有效期为 10 年');
    expect(wrapper.text()).not.toContain('不能超过 730 天');
    await save();
    expect(savedConf().validity).toBe('10y');
    expect(router.back).toHaveBeenCalledOnce();
    expect(saveProfile).not.toHaveBeenCalled();
  });

  it('saves an edited maximum and displays the same limit after reopening', async () => {
    await open();
    await wrapper.get('.validity-input-group input').setValue('20');
    expect(wrapper.text()).toContain('最大有效期为 20 年');
    await save();
    const validity = savedConf().validity;
    wrapper.unmount();
    await open(fixture(validity));
    expect((wrapper.get('.validity-input-group input').element as HTMLInputElement).value).toBe('20');
    expect(wrapper.text()).toContain('最大有效期为 20 年');
  });

  it('accepts a 50-year root template and a day-based duration above the former input ceiling', async () => {
    await open(fixture('50y', true));
    await save();
    expect(savedConf().validity).toBe('50y');
    vi.mocked(modifyProfile).mockClear();
    await wrapper.get('.validity-input-group select').setValue('d');
    await wrapper.get('.validity-input-group input').setValue('21900');
    await save();
    expect(savedConf().validity).toBe('21900d');
  });

  it('preserves legacy minute-based limits and keeps the amount when changing units', async () => {
    await open(fixture('12m'));
    expect(wrapper.text()).toContain('最大有效期为 12 分钟');
    expect(wrapper.findAll('.validity-input-group option').map((option) => option.text())).not.toContain('月');
    await save();
    expect(savedConf().validity).toBe('12m');
    vi.mocked(modifyProfile).mockClear();
    await wrapper.get('.validity-input-group select').setValue('y');
    await save();
    expect(savedConf().validity).toBe('12y');
  });

  it('keeps the selected unit while the amount is cleared and entered again', async () => {
    await open(fixture('21900d'));
    await wrapper.get('.validity-input-group input').setValue('');
    expect((wrapper.get('.validity-input-group select').element as HTMLSelectElement).value).toBe('d');
    await wrapper.get('.validity-input-group input').setValue('3650');
    await save();
    expect(savedConf().validity).toBe('3650d');
  });

  it.each(['0', ''])('blocks saving an invalid maximum: %s', async (value) => {
    await open();
    await wrapper.get('.validity-input-group input').setValue(value);
    await save();
    expect(modifyProfile).not.toHaveBeenCalled();
    expect(saveProfile).not.toHaveBeenCalled();
    expect(vi.mocked(ElMessage.warning).mock.calls.length + vi.mocked(ElMessage.error).mock.calls.length).toBeGreaterThan(0);
  });
});

describe('TLS server profile extended key usage', () => {
  it.each([false, true])('requires server authentication to be mandatory before saving (required: %s)', async (required) => {
    await open(tlsServerFixture(required));
    await save();

    if (required) {
      const savedEku = savedConf().extensions.find((ext: any) => ext.type.oid === '2.5.29.37');
      expect(savedEku.extendedKeyUsage.usages).toMatchObject([
        { oid: '1.3.6.1.5.5.7.3.1', required: true },
        { oid: '1.3.6.1.5.5.7.3.2', required: false }
      ]);
    } else {
      expect(wrapper.text()).toContain('请将 服务器身份验证 设为必选');
      expect(modifyProfile).not.toHaveBeenCalled();
    }
  });
});

it('shows all KU and EKU choices and restores required flags for reselected legacy usages', async () => {
  const data = tlsServerFixture();
  const conf = JSON.parse(data.conf);
  const privateOid = '1.3.6.1.4.1.55555.1';
  conf.extensions[0].keyUsage.usages.push({ value: 'nonRepudiation', required: false }, { value: 'contentCommitment', required: true });
  conf.extensions[1].extendedKeyUsage.usages.push({ oid: privateOid, required: true });
  data.conf = JSON.stringify(conf);
  await open(data);

  const rows = () => wrapper.findAll('.keyusage-grid .keyusage-checkbox-item');
  const row = (label: string) => rows().find((item) => item.find('label').text() === label)!;
  expect(rows()).toHaveLength(9 + 10 + 1);
  expect(row('不可否认性').text()).toContain('推荐');
  expect(row('证书签名').text()).not.toContain('推荐');
  expect(row('服务器身份验证').text()).toContain('推荐');
  expect(row('代码签名').text()).not.toContain('推荐');
  for (const label of ['不可否认性', privateOid]) {
    const inputs = () => row(label).findAll<HTMLInputElement>('input');
    expect(inputs()[1].element.checked).toBe(true);
    await inputs()[0].setValue(false);
    expect(inputs()[1].element.disabled).toBe(true);
    await inputs()[0].setValue(true);
    expect(inputs()[1].element.checked).toBe(true);
  }
  await row('代码签名').get('input').setValue(true);
  await save();
  const saved = savedConf();
  expect(saved.extensions[0].keyUsage.usages.map(({ value, required }) => [value, required])).toEqual([
    ['digitalSignature', true],
    ['nonRepudiation', true]
  ]);
  expect(saved.extensions[1].extendedKeyUsage.usages).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ oid: privateOid, required: true }),
      expect.objectContaining({ oid: '1.3.6.1.5.5.7.3.3', required: false })
    ])
  );
  wrapper.unmount();
  await open({ ...data, conf: JSON.stringify(saved) });
  expect(
    row(privateOid)
      .findAll<HTMLInputElement>('input')
      .every((input) => input.element.checked)
  ).toBe(true);
  expect(row('代码签名').get<HTMLInputElement>('input').element.checked).toBe(true);
});

it('keeps the full KU and EKU lists when a template uses type names and mixed optional usage formats', async () => {
  const data = tlsServerFixture();
  const conf = JSON.parse(data.conf);
  conf.extensions = [
    { type: { name: 'KeyUsage' }, keyUsage: { usages: [{ required: ['digitalSignature'] }, 'keyAgreement'] } },
    { type: { name: 'ExtendedKeyUsage' }, extendedKeyUsage: { required: ['serverAuth'], usages: ['1.3.6.1.5.5.7.3.2'] } }
  ];
  await open({ ...data, conf: JSON.stringify(conf) });
  const grids = wrapper.findAll('.keyusage-grid');
  expect(grids.map((grid) => grid.findAll('.keyusage-checkbox-item').length)).toEqual([9, 10]);
  for (const label of ['密钥协商', '客户端身份验证']) {
    const row = wrapper.findAll('.keyusage-checkbox-item').find((item) => item.get('label').text() === label)!;
    expect(row.get<HTMLInputElement>('input').element.checked).toBe(true);
  }
  await save();
  const saved = savedConf();
  expect(saved.extensions[0].keyUsage.usages).toMatchObject([
    { value: 'digitalSignature', required: true },
    { value: 'keyAgreement', required: false }
  ]);
  expect(saved.extensions[1].extendedKeyUsage.usages).toMatchObject([
    { value: 'serverAuth', required: true },
    { value: 'clientAuth', required: false }
  ]);
});

it('shows all EKUs without recommendations for a root CA template', async () => {
  const data = fixture('10y', true);
  const conf = JSON.parse(data.conf);
  conf.extensions.push({ type: 'ExtendedKeyUsage', extendedKeyUsage: { usages: [] } });
  await open({ ...data, conf: JSON.stringify(conf) });
  const grid = wrapper.findAll('.keyusage-grid').find((item) => item.text().includes('服务器身份验证'))!;
  expect(grid.findAll('.keyusage-checkbox-item')).toHaveLength(10);
  expect(grid.text()).not.toContain('推荐');
});

it('lets TLS server profiles select and require non-repudiation', async () => {
  await open(tlsServerFixture());
  const usage = wrapper.findAll('.keyusage-grid .keyusage-checkbox-item').find((item) => item.text().includes('不可否认性'));
  expect(usage).toBeDefined();
  const [allowed, required] = usage!.findAll<HTMLInputElement>('input[type="checkbox"]');
  expect(required.element.disabled).toBe(true);

  await allowed.setValue(true);
  expect(required.element.disabled).toBe(false);
  await required.setValue(true);
  await save();

  const savedKu = savedConf().extensions.find((ext: any) => ext.type.oid === '2.5.29.15');
  expect(savedKu.keyUsage.usages).toMatchObject([
    { value: 'digitalSignature', required: true },
    { value: 'nonRepudiation', required: true }
  ]);
});

describe('editing an existing server double-certificate profile', () => {
  it.each([
    { role: 'SIGNING', name: 'TLS服务器证书模板', pairedProfileId: 6, usageLabel: '不可否认性', usage: 'nonRepudiation' },
    { role: 'ENCRYPTION', name: 'TLS服务器加密证书模板', pairedProfileId: 5, usageLabel: '密钥协商', usage: 'keyAgreement' }
  ])('keeps pairing and DNS SAN mapping when saving KU and EKU for $role', async ({ role, name, pairedProfileId, usageLabel, usage }) => {
    const profileCategory = role === 'SIGNING' ? 'DUAL_SIGN' : 'DUAL_ENC';
    const data = { ...tlsServerFixture(), name, profileCategory, pairedProfileId };
    const conf = JSON.parse(data.conf);
    const dualCert = { pairName: 'tls-server-dual', pairDisplayName: 'TLS服务器双证书', role, pairedProfileId };
    conf.dualCert = dualCert;
    if (role === 'SIGNING') {
      conf.subject[0] = { type: 'commonName', minOccurs: 1, toSAN: 'DNSName' };
    } else {
      conf.subject = { rdns: [{ ...conf.subject[0], toSAN: 'DNSName' }] };
      conf.extensions[0].keyUsage.usages = [{ value: 'keyEncipherment', required: true }];
    }
    data.conf = JSON.stringify(conf);

    await open(data);
    const ku = wrapper.findAll('.keyusage-checkbox-item').find((item) => item.text().includes(usageLabel));
    const [allowed, required] = ku!.findAll<HTMLInputElement>('input[type="checkbox"]');
    await allowed.setValue(true);
    await required.setValue(true);
    const eku = wrapper.findAll('.keyusage-checkbox-item').find((item) => item.text().includes('客户端身份验证'));
    await eku!.get('input[type="checkbox"]').setValue(false);
    await save();

    const saved = savedConf();
    expect(vi.mocked(modifyProfile).mock.calls[0][0].co).toMatchObject({ profileCategory, pairedProfileId });
    expect(saved.dualCert).toEqual(dualCert);
    expect(saved.subject).toContainEqual(expect.objectContaining({ type: expect.objectContaining({ oid: '2.5.4.3' }), toSAN: 'DNSName' }));
    expect(saved.extensions[0].keyUsage.usages).toContainEqual(expect.objectContaining({ value: usage, required: true }));
    expect(saved.extensions[1].extendedKeyUsage.usages).toMatchObject([{ value: 'serverAuth', required: true }]);
  });

  it('retains the existing stable pair name when saving a combination template', async () => {
    const dualCert = {
      pairName: 'tls-server-dual',
      pairDisplayName: 'TLS服务器双证书',
      pairDescription: '站点配对说明',
      signProfileId: 5,
      encProfileId: 6
    };
    await open({ id: '14', name: '服务器双证书组合', type: 'DualEntity', conf: JSON.stringify({ certLevel: 'DualEntity', dualCert }) });
    await save();
    expect(savedConf().dualCert).toEqual(dualCert);
  });
});

describe('fixed custom certificate extensions', () => {
  const oid = '1.3.6.1.4.1.45522.900.1';

  it('adds a fixed value and reopens the saved configuration', async () => {
    await open();
    await wrapper
      .findAll('button')
      .find((button) => button.text() === '添加扩展')!
      .trigger('click');
    const extension = wrapper.findAll('.extension-item').at(-1)!;
    await extension.get('select').setValue('Custom');
    await extension.get('input[aria-label="扩展名称"]').setValue('系统编号');
    await extension.get('input[aria-label="扩展 OID"]').setValue(oid);
    await extension.get('input[aria-label="模板固定值"]').setValue('系统-A');
    await save();

    const conf = savedConf();
    expect(conf.extensions.at(-1)).toEqual({
      type: { oid, description: '系统编号' },
      required: true,
      critical: false,
      inRequest: 'forbidden',
      constant: { type: 'UTF8', value: '系统-A' }
    });

    wrapper.unmount();
    vi.mocked(modifyProfile).mockClear();
    await open({ ...fixture(), conf: JSON.stringify(conf) });
    expect(wrapper.get<HTMLInputElement>('input[aria-label="模板固定值"]').element.value).toBe('系统-A');
    await save();
    expect(savedConf().extensions.at(-1)).toEqual(conf.extensions.at(-1));
  });

  it('blocks saving when an imported fixed extension duplicates an OID', async () => {
    const data = fixture();
    const conf = JSON.parse(data.conf);
    conf.extensions.push({ type: oid }, { type: { oid, description: '系统编号' }, constant: { type: 'UTF8', value: '系统-A' } });
    await open({ ...data, conf: JSON.stringify(conf) });

    await save();
    expect(ElMessage.error).toHaveBeenCalledWith(expect.stringContaining('OID 重复'));
    expect(modifyProfile).not.toHaveBeenCalled();
  });
});

it('拒绝以类型名和 OID 重复配置同一个标准扩展', async () => {
  const data = fixture();
  const conf = JSON.parse(data.conf);
  conf.extensions.push({ type: 'KeyUsage', keyUsage: { usages: [{ required: ['digitalSignature'] }] } });
  await open({ ...data, conf: JSON.stringify(conf) });
  await save();
  expect(ElMessage.error).toHaveBeenCalledWith(expect.stringContaining('OID 重复'));
  expect(modifyProfile).not.toHaveBeenCalled();
});
