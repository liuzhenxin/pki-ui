import { expect, test, type Page, type Route } from '@playwright/test';

const name = 'FAW-VW SM2 APPS-01 下级 CA';
const subjectExactDn = 'DC=IN,DC=FAW-VW,CN=FAW-VW-CA-SM2-APPS-01';
const config = JSON.stringify({
  metadata: { category: name },
  certLevel: 'SubCA',
  validity: '40y',
  keepSubjectOrder: true,
  subjectExactDn,
  keyAlgorithms: ['SM2P256V1'],
  signatureAlgorithms: ['SM3WITHSM2'],
  subject: [
    { type: 'domainComponent', minOccurs: 2, maxOccurs: 2, regex: 'IN|FAW-VW' },
    { type: 'commonName', maxOccurs: 1, regex: 'FAW-VW-CA-SM2-APPS-01' }
  ],
  extensions: [
    { type: 'CertificatePolicies', required: true, certificatePolicies: { certificatePolicyInformations: [{ policyIdentifier: '2.5.29.32.0' }] } },
    {
      type: 'KeyUsage',
      required: true,
      critical: false,
      inRequest: 'forbidden',
      keyUsage: { usages: [{ required: ['keyCertSign', 'cRLSign'] }] }
    },
    { type: 'BasicConstraints', required: true, critical: true, basicConstraints: { pathLen: 0 } }
  ]
});
const profile = { id: '20', name, type: 'SubCA', conf: config };

async function mockProfiles(page: Page, getRecords: () => (typeof profile)[], handleRequest: (route: Route, url: URL) => Promise<boolean>) {
  await page.addInitScript(() => localStorage.setItem('Admin-Token', 'fixture-ca-template-transfer-session'));
  await page.route('**/dev-api/**', async (route) => {
    const url = new URL(route.request().url());
    url.pathname = url.pathname.replace('/dev-api', '');
    if (await handleRequest(route, url)) return;
    const records = getRecords();
    const responses: Record<string, unknown> = {
      '/admin/v1/users/profile': {
        id: '1',
        username: 'fixture',
        permissions: ['ca:profile:page', 'ca:profile:import', 'ca:profile:export', 'ca:profile:detail', 'ca:profile:modify'],
        extValues: { tenantId: '4' }
      },
      '/admin/v1/tenants/4': { name: 'CA', status: -1 },
      '/admin/v1/menus/list-tree-user': [
        {
          path: '/ca',
          name: 'Ca',
          component: 'Layout',
          meta: { title: 'CA' },
          children: [
            { path: 'profile', name: 'CaProfile', component: 'ca/profile/index', meta: { title: '模板管理' } },
            { path: 'profile/form', name: 'CaProfileForm', component: 'ca/profile/form', hidden: true, meta: { title: '修改证书模板' } }
          ]
        }
      ],
      '/ca/v1/profiles/page': { records, total: records.length },
      '/ca/v1/profiles/20': profile
    };
    await route.fulfill({ json: { code: 'OK', data: responses[url.pathname] ?? [] } });
  });
}

test('uploads a JSON certificate profile and refreshes the list after import', async ({ page }) => {
  const filename = 'apps01-subca.json';
  let imported = false;
  await mockProfiles(
    page,
    () => (imported ? [profile] : []),
    async (route, url) => {
      if (url.pathname !== '/ca/v1/profiles/import') return false;
      const request = route.request();
      expect(request.method()).toBe('POST');
      expect(request.headers()['content-type']).toMatch(/^multipart\/form-data;.*boundary=/);
      expect(request.postData()).toContain(`name="files"; filename="${filename}"`);
      expect(request.postData()).toContain(config);
      imported = true;
      await route.fulfill({ json: { code: 'OK', data: null } });
      return true;
    }
  );
  await page.goto('/ca/profile');
  await page.getByRole('button', { name: '导入', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '导入证书模板' });
  await dialog.locator('input[type=file]').setInputFiles({ name: filename, mimeType: 'application/json', buffer: Buffer.from(config) });
  await dialog.getByRole('button', { name: /确\s*定/ }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: name })).toBeVisible();
});

test('downloads a JSON archive for the selected profile', async ({ page }) => {
  await mockProfiles(
    page,
    () => [profile],
    async (route, url) => {
      if (url.pathname !== '/ca/v1/profiles/export') return false;
      const request = route.request();
      expect(request.method()).toBe('POST');
      expect(url.searchParams.get('format')).toBe('json');
      expect(request.postDataJSON()).toEqual(['20']);
      await route.fulfill({ contentType: 'application/zip', body: Buffer.from('504b0506' + '00'.repeat(18), 'hex') });
      return true;
    }
  );
  await page.goto('/ca/profile');
  await page.getByRole('row').filter({ hasText: name }).locator('label.el-checkbox').click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('certificate-profiles.zip');
});

for (const certLevel of ['RootCA', 'SubCA']) {
  test(`shows the Windows DN order in ${certLevel} template details and saves DER order`, async ({ page }) => {
    const subject = [
      { type: 'country', minOccurs: 0 },
      { type: 'domainComponent', minOccurs: 0, maxOccurs: 2 },
      { type: 'organization', minOccurs: 0 },
      { type: 'organizationalUnit', minOccurs: 0 },
      { type: 'commonName', minOccurs: 1 }
    ];
    const extensions = [
      { type: 'SubjectKeyIdentifier', required: true },
      { type: 'BasicConstraints', required: true, critical: true, basicConstraints: { pathLen: certLevel === 'RootCA' ? 1 : 0 } },
      { type: 'KeyUsage', required: true, critical: true, keyUsage: { usages: [{ required: ['keyCertSign', 'cRLSign'] }] } },
      {
        type: 'CertificatePolicies',
        required: true,
        certificatePolicies: { certificatePolicyInformations: [{ policyIdentifier: '2.5.29.32.0' }] }
      }
    ];
    const inputSubject = certLevel === 'RootCA' ? subject : [subject[0], subject[2], subject[3], subject[1], subject[4]];
    const caProfile = {
      ...profile,
      name: `${certLevel}证书模板`,
      type: certLevel,
      conf: JSON.stringify({
        certLevel,
        validity: certLevel === 'RootCA' ? '50y' : '40y',
        notBeforeTime: 'current',
        keypairGeneration: 'Forbidden',
        keyAlgorithms: ['RSA-2048'],
        signatureAlgorithms: ['SHA256withRSA'],
        subject: inputSubject,
        extensions
      })
    };
    await mockProfiles(
      page,
      () => [caProfile],
      async (route, url) => {
        if (url.pathname === '/ca/v1/profiles/20') {
          await route.fulfill({ json: { code: 'OK', data: caProfile } });
          return true;
        }
        if (url.pathname === '/ca/v1/profiles' && route.request().method() === 'PUT') {
          await route.fulfill({ json: { code: 'OK', data: null } });
          return true;
        }
        return false;
      }
    );
    const windowsOrder = ['通用名称(CN)', '组织单位(OU)', '组织(O)', '域名组件(DC)', '国家(C)'];
    await page.goto('/ca/profile');
    await page.getByRole('row').filter({ hasText: caProfile.name }).getByRole('button', { name: '详情' }).click();
    const dialog = page.getByRole('dialog', { name: '证书模板详情' });
    await expect(dialog.locator('.type-label')).toHaveText(windowsOrder);

    await page.goto('/ca/profile/form?id=20');
    await page.getByRole('tab', { name: '主题信息' }).click();
    await expect(page.locator('.rdn-title')).toHaveText(windowsOrder);
    const modified = page.waitForRequest((request) => request.url().endsWith('/ca/v1/profiles') && request.method() === 'PUT');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    const saved = JSON.parse((await modified).postDataJSON().co.conf);
    expect(saved).toMatchObject({ keypairGeneration: 'Forbidden', subject, extensions });
  });
}

test('editing the imported APPS-01 profile preserves its fixed DN and signing extensions', async ({ page }) => {
  await mockProfiles(
    page,
    () => [profile],
    async (route, url) => {
      if (url.pathname !== '/ca/v1/profiles' || route.request().method() !== 'PUT') return false;
      await route.fulfill({ json: { code: 'OK', data: null } });
      return true;
    }
  );
  await page.goto('/ca/profile');
  await page.goto('/ca/profile/form?id=20');
  await page.getByRole('tab', { name: '主题信息' }).click();
  await expect(page.getByRole('textbox', { name: '固定主题（DER 顺序）' })).toHaveValue(subjectExactDn);
  const modify = page.waitForRequest((request) => request.url().endsWith('/ca/v1/profiles') && request.method() === 'PUT');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  const saved = JSON.parse((await modify).postDataJSON().co.conf);
  expect(saved).toMatchObject({ subjectExactDn, keepSubjectOrder: true, validity: '40y' });
  expect(saved.extensions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ critical: false, inRequest: 'forbidden' }),
      expect.objectContaining({ certificatePolicies: { certificatePolicyInformations: [{ policyIdentifier: '2.5.29.32.0' }] } })
    ])
  );
});

test('replaces and clears a CPS URI without removing the policy or other qualifiers', async ({ page }) => {
  const originalCps = { type: 'cpsUri', value: 'http://crl.faw-vw.com/cps.htm' };
  const notice = { type: 'userNotice', value: 'Read the issuing policy' };
  const initialConf = JSON.parse(config);
  const policy = initialConf.extensions[0].certificatePolicies.certificatePolicyInformations[0];
  policy.policyQualifiers = [originalCps, notice];
  let editedProfile = { ...profile, conf: JSON.stringify(initialConf) };

  await mockProfiles(
    page,
    () => [editedProfile],
    async (route, url) => {
      const method = route.request().method();
      if (url.pathname === '/ca/v1/profiles/20' && method === 'GET') {
        await route.fulfill({ json: { code: 'OK', data: editedProfile } });
        return true;
      }
      if (url.pathname === '/ca/v1/profiles' && method === 'PUT') {
        editedProfile = { ...editedProfile, conf: route.request().postDataJSON().co.conf };
        await route.fulfill({ json: { code: 'OK', data: null } });
        return true;
      }
      return false;
    }
  );

  await page.goto('/ca/profile');
  async function openCpsEditor() {
    await page.goto('/ca/profile/form?id=20');
    await page.getByRole('tab', { name: '扩展信息' }).click();
    return page.getByRole('textbox', { name: 'CPS URI', exact: true });
  }
  async function saveCps() {
    const request = page.waitForRequest((request) => request.url().endsWith('/ca/v1/profiles') && request.method() === 'PUT');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    const saved = JSON.parse((await request).postDataJSON().co.conf);
    await expect(page).toHaveURL(/\/ca\/profile$/);
    return saved.extensions.find((ext: { certificatePolicies?: unknown }) => ext.certificatePolicies).certificatePolicies;
  }

  const replacement = 'https://example.test/pki/cps';
  let cps = await openCpsEditor();
  await expect(cps).toHaveValue(originalCps.value);
  await cps.fill(replacement);
  expect(await saveCps()).toEqual({
    certificatePolicyInformations: [{ policyIdentifier: '2.5.29.32.0', policyQualifiers: [{ type: 'cpsUri', value: replacement }, notice] }]
  });

  cps = await openCpsEditor();
  await expect(cps).toHaveValue(replacement);
  await cps.clear();
  expect(await saveCps()).toEqual({
    certificatePolicyInformations: [{ policyIdentifier: '2.5.29.32.0', policyQualifiers: [notice] }]
  });

  await expect(await openCpsEditor()).toHaveValue('');
});

test('shows all subject fields, marks recommendations by purpose and restores a deleted custom OID', async ({ page }) => {
  const type = { oid: '1.3.6.1.4.1.99999.42', description: '企业内部编号' };
  const custom = { type, minOccurs: 0, maxOccurs: 3, regex: '[A-Z]+' };
  const record = {
    ...profile,
    name: '内部设备',
    type: 'EndEntity',
    conf: JSON.stringify({
      certLevel: 'EndEntity',
      metadata: { purpose: 'TLS_SERVER' },
      validity: '1y',
      subject: [{ type: 'commonName' }, custom],
      extensions: [
        { type: 'KeyUsage', keyUsage: { usages: [{ required: ['digitalSignature'] }] } },
        { type: 'ExtendedKeyUsage', extendedKeyUsage: { required: ['serverAuth'] } }
      ]
    })
  };
  await mockProfiles(
    page,
    () => [record],
    async (route, url) => {
      if (url.pathname === '/ca/v1/profiles/20') {
        await route.fulfill({ json: { code: 'OK', data: record } });
        return true;
      }
      if (url.pathname === '/ca/v1/profiles' && route.request().method() === 'PUT') {
        record.conf = route.request().postDataJSON().co.conf;
        await route.fulfill({ json: { code: 'OK' } });
        return true;
      }
      return false;
    }
  );
  await page.goto('/ca/profile');
  const edit = async () => {
    await page.goto('/ca/profile/form?id=20');
    await page.getByRole('tab', { name: '主题信息' }).click();
  };
  await edit();
  const row = page.locator('.rdn-item').filter({ has: page.getByText(type.description, { exact: true }) });
  await row.getByRole('button', { name: '删除' }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole('button', { name: '添加字段' }).click();
  const blank = page.locator('.rdn-item').last();
  await blank.getByRole('combobox', { name: '字段类型' }).click();
  await expect(page.getByRole('option', { name: /邮政地址/ })).not.toContainText('推荐');
  await expect(page.getByRole('option', { name: /通用名称/ })).toContainText('推荐');
  await page.getByRole('option', { name: new RegExp(type.description) }).click();
  const shortcuts = page.locator('.quick-add-section');
  await expect(shortcuts.getByText(/通用名称/)).toContainText('推荐');
  await expect(shortcuts.getByText(/邮政地址/)).not.toContainText('推荐');
  await page.getByRole('tab', { name: '基本信息' }).click();
  const purpose = page.locator('.el-form-item').filter({ has: page.getByText('模板用途', { exact: true }) });
  await purpose.getByText('TLS 服务器', { exact: true }).click();
  await page.getByRole('option', { name: '通用终端证书', exact: true }).click();
  await page.getByRole('tab', { name: '主题信息' }).click();
  await expect(shortcuts.getByText(/邮政地址/)).toContainText('推荐');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page).toHaveURL(/\/ca\/profile$/);
  expect(JSON.parse(record.conf).subject).toContainEqual(custom);
  await edit();
  await expect(row.locator('.rdn-title')).toHaveText(type.description);
});

test('shows and saves key usage by OID and SAN by extension name', async ({ page }) => {
  const keyUsage = { usages: [{ required: ['digitalSignature'], optional: ['contentCommitment'] }] };
  const subjectAltName = { modes: ['DNSName', 'IPAddress', 'rfc822Name', 'directoryName', 'x400Address'] };
  const authorityKeyIdentifier = { useIssuerAndSerial: true };
  const tlsProfile = {
    ...profile,
    name: 'TLS服务器证书模板',
    type: 'EndEntity',
    conf: JSON.stringify({
      certLevel: 'EndEntity',
      validity: '2y',
      keyAlgorithms: ['RSA-2048'],
      signatureAlgorithms: ['SHA256withRSA'],
      subject: [{ type: 'commonName' }],
      extensions: [
        { type: { oid: '2.5.29.15' }, required: true, keyUsage },
        {
          type: 'subjectAlternativeName',
          inRequest: 'required',
          subjectAltName: { modes: ['dNSName', 'DNSName', 'IPAddress', 'iPAddress', 'RFC822Name'] }
        },
        { type: { oid: '2.5.29.37' }, extendedKeyUsage: { required: ['serverAuth'] } },
        { type: 'AuthorityKeyIdentifier', authorityKeyIdentifier }
      ]
    })
  };
  await mockProfiles(
    page,
    () => [tlsProfile],
    async (route, url) => {
      const method = route.request().method();
      if (url.pathname === '/ca/v1/profiles/20' && method === 'GET') {
        await route.fulfill({ json: { code: 'OK', data: tlsProfile } });
        return true;
      }
      if (url.pathname === '/ca/v1/profiles' && method === 'PUT') {
        const { name, conf } = route.request().postDataJSON().co;
        Object.assign(tlsProfile, { name, conf });
        await route.fulfill({ json: { code: 'OK', data: null } });
        return true;
      }
      return false;
    }
  );

  await page.goto('/ca/profile');
  await page.goto('/ca/profile/form?id=20');
  const purpose = page.locator('.el-form-item').filter({ has: page.getByText('模板用途', { exact: true }) });
  await expect(purpose).toContainText('TLS 服务器');
  await page.getByPlaceholder('请输入模板名称').fill('邮件服务设备');
  await expect(purpose).toContainText('TLS 服务器');
  await page.getByRole('tab', { name: '扩展信息' }).click();
  await expect(page.getByRole('checkbox', { name: '数字签名', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '不可否认性', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'DNS 名称', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'IP地址', exact: true })).toBeChecked();

  const grids = page.locator('.keyusage-grid');
  await expect(grids).toHaveCount(3);
  for (const width of [1440, 960, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() =>
        grids.evaluateAll((elements) =>
          elements.flatMap((grid) =>
            Array.from(grid.querySelectorAll('label.el-checkbox'))
              .filter((label) => {
                const bounds = label.getBoundingClientRect();
                const row = label.closest('.keyusage-checkbox-item')!.getBoundingClientRect();
                return bounds.width === 0 || bounds.right > Math.min(row.right, window.innerWidth) || bounds.left < 0;
              })
              .map((label) => label.textContent?.trim())
          )
        )
      )
      .toEqual([]);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(grids.nth(0).locator('.keyusage-checkbox-item')).toHaveCount(9);
  await expect(grids.nth(2).locator('.keyusage-checkbox-item')).toHaveCount(10);
  const choices = grids.locator('.keyusage-checkbox-item');
  await expect(choices).toHaveCount(28);
  for (const choice of await choices.all()) {
    const label = choice.locator('label').first();
    const checkbox = label.getByRole('checkbox');
    await expect(checkbox).toBeEnabled();
    if (await checkbox.isChecked()) continue;
    await label.click();
    await expect(checkbox).toBeChecked();
    await label.click();
    await expect(checkbox).not.toBeChecked();
    await expect(choices).toHaveCount(28);
  }

  const codeSigning = page.getByRole('checkbox', { name: '代码签名', exact: true });
  const codeSigningLabel = page.locator('label').filter({ has: codeSigning });
  await codeSigningLabel.click();
  await codeSigningLabel.click();
  await expect(codeSigningLabel).toBeVisible();
  await codeSigningLabel.click();

  const group = page.getByRole('group').filter({ has: page.getByRole('checkbox', { name: 'DNS 名称', exact: true }) });
  await expect(group.getByRole('checkbox')).toHaveCount(9);
  await expect(group.locator('.keyusage-checkbox-item').filter({ hasText: '推荐' }).locator('label')).toHaveText(['DNS 名称', 'IP地址']);
  const email = group.getByRole('checkbox', { name: '电子邮件地址', exact: true });
  const directory = group.getByRole('checkbox', { name: '目录名称', exact: true });
  await expect(email).toBeChecked();
  const emailLabel = group.getByText('电子邮件地址', { exact: true });
  await emailLabel.click();
  await expect(email).not.toBeChecked();
  await expect(emailLabel).toBeVisible();
  await emailLabel.click();
  await group.getByText('目录名称', { exact: true }).click();
  await group.getByText('X.400 地址', { exact: true }).click();

  const headers = page.locator('.extension-header');
  const titles = headers.locator('> span');
  const order = ['增强密钥用法', '主体备用名称', '密钥用法', '颁发机构密钥标识符'];
  await expect(headers.first().getByRole('button', { name: '上移' })).toBeDisabled();
  await expect(headers.last().getByRole('button', { name: '下移' })).toBeDisabled();
  const moveEkuUp = headers.filter({ hasText: '增强密钥用法' }).getByRole('button', { name: '上移' });
  await moveEkuUp.click();
  await moveEkuUp.click();
  await expect(moveEkuUp).toBeDisabled();
  await headers.nth(1).getByRole('button', { name: '下移' }).click();
  await expect(titles).toHaveText(order);
  await expect(codeSigning).toBeChecked();
  await expect(directory).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '数字签名', exact: true })).toBeChecked();

  await page.getByRole('tab', { name: '基本信息' }).click();
  await purpose.getByText('TLS 服务器', { exact: true }).click();
  await page.getByRole('option', { name: '通用终端证书', exact: true }).click();

  const request = page.waitForRequest((item) => item.url().endsWith('/ca/v1/profiles') && item.method() === 'PUT');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  expect(JSON.parse((await request).postDataJSON().co.conf).extensions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        keyUsage: {
          usages: [
            expect.objectContaining({ value: 'digitalSignature', required: true }),
            expect.objectContaining({ value: 'nonRepudiation', required: false })
          ]
        }
      }),
      expect.objectContaining({ inRequest: 'required', subjectAltName }),
      expect.objectContaining({ authorityKeyIdentifier })
    ])
  );
  await expect(page).toHaveURL(/\/ca\/profile$/);
  await page.goto('/ca/profile/form?id=20');
  await expect(purpose).toContainText('通用终端证书');
  await expect(page.getByPlaceholder('请输入模板名称')).toHaveValue('邮件服务设备');
  await page.getByRole('tab', { name: '扩展信息' }).click();
  await expect(titles).toHaveText(order);
  await expect(email).toBeChecked();
  await expect(directory).toBeChecked();
  await expect(group.getByRole('checkbox', { name: 'X.400 地址' })).toBeChecked();
  await expect(codeSigning).toBeChecked();
});

test('扩展设置支持策略、名称约束、AIA、颁发者名称、TLS 和 S/MIME 编辑回显', async ({ page }) => {
  test.setTimeout(90000);
  const conf = JSON.parse(config);
  conf.extensions.push(
    { type: 'AuthorityInfoAccess', authorityInfoAccess: { includeCaIssuers: true, includeOcsp: true } },
    { type: 'NameConstraints', critical: true, nameConstraints: { permittedSubtrees: [{ dnsName: 'example.org' }] } },
    { type: 'IssuerAlternativeName' },
    { type: 'TLSFeature', tlsFeature: { features: [2] } },
    { type: 'SMIMECapabilities', smimeCapabilities: { capabilities: [{ capabilityId: { oid: '1.2.840.113549.3.2' }, parameter: { integer: 128 } }] } }
  );
  let record = { ...profile, conf: JSON.stringify(conf) };
  await mockProfiles(
    page,
    () => [record],
    async (route, url) => {
      if (url.pathname === '/ca/v1/profiles/20') {
        await route.fulfill({ json: { code: 'OK', data: record } });
        return true;
      }
      if (url.pathname === '/ca/v1/profiles' && route.request().method() === 'PUT') {
        record = { ...record, conf: route.request().postDataJSON().co.conf };
        await route.fulfill({ json: { code: 'OK', data: null } });
        return true;
      }
      return false;
    }
  );
  async function openExtensions() {
    await page.goto('/ca/profile/form?id=20');
    await page.getByRole('tab', { name: '扩展信息' }).click();
  }
  await page.goto('/ca/profile');
  await openExtensions();
  await page.getByRole('textbox', { name: '策略 OID' }).fill('1.2.3.4');
  await page.getByRole('textbox', { name: '用户声明' }).fill('签发策略一');
  await page.getByRole('button', { name: '添加策略' }).click();
  await page.getByRole('textbox', { name: '策略 OID' }).last().fill('1.2.3.5');
  await page
    .locator('.el-select')
    .filter({ has: page.getByRole('combobox', { name: '请求方式' }) })
    .click({ timeout: 7000 });
  await page.getByRole('option', { name: '可选', exact: true }).click();
  await page.getByText('OCSP 地址', { exact: true }).click();
  await page.getByRole('button', { name: '添加排除范围' }).click();
  await page.getByRole('textbox', { name: '约束范围' }).last().fill('blocked.example.org');
  await page.getByRole('button', { name: '添加颁发者备用名称' }).click();
  await page.getByRole('textbox', { name: '颁发者备用名称' }).fill('ca.example.org');
  await page
    .locator('.el-select')
    .filter({ has: page.getByRole('combobox', { name: 'TLS 功能' }) })
    .click({ timeout: 7000 });
  await page.getByRole('option', { name: /^5 ·/ }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('textbox', { name: '算法参数' }).fill('64');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page).toHaveURL(/\/ca\/profile$/);
  const saved = JSON.parse(record.conf).extensions;
  expect(saved[0].certificatePolicies.certificatePolicyInformations).toEqual([
    { policyIdentifier: '1.2.3.4', policyQualifiers: [{ type: 'userNotice', value: '签发策略一' }] },
    { policyIdentifier: '1.2.3.5' }
  ]);
  expect(saved[1].inRequest).toEqual('optional');
  expect(saved[3].authorityInfoAccess).toEqual({ includeCaIssuers: true, includeOcsp: false });
  expect(saved[4].nameConstraints).toEqual({
    permittedSubtrees: [{ dnsName: 'example.org' }],
    excludedSubtrees: [{ dnsName: 'blocked.example.org' }]
  });
  expect(saved[5].issuerAltName.names).toEqual([{ type: 'DNSName', value: 'ca.example.org' }]);
  expect(saved[6].tlsFeature.features).toEqual([2, 5]);
  expect(saved[7].smimeCapabilities.capabilities[0].parameter.integer).toBe(64);
  await openExtensions();
  await expect(page.getByRole('textbox', { name: '用户声明' }).first()).toHaveValue('签发策略一');
  await expect(page.getByRole('textbox', { name: '约束范围' }).last()).toHaveValue('blocked.example.org');
  await expect(page.getByRole('textbox', { name: '算法参数' })).toHaveValue('64');
  await expect(page.getByRole('checkbox', { name: 'OCSP 地址' })).not.toBeChecked();
});
