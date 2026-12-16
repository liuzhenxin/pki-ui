import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { csrWithThreeDc } from './fixtures/csr';

const profiles = [
  { id: '10', name: '设备证书模板', type: 'EndEntity' },
  { id: '11', name: 'TLS 服务器证书模板', type: 'EndEntity', profileCategory: 'DUAL_SIGN' },
  { id: '12', name: 'TLS 服务器加密模板', type: 'EndEntity', conf: JSON.stringify({ dualCert: { role: 'ENCRYPTION' } }) },
  { id: '13', name: 'TLS 双证书模板', type: 'DualEntity', conf: JSON.stringify({ dualCert: { signProfileId: '11', encProfileId: '12' } }) },
  { id: '14', name: '未授权模板', type: 'EndEntity' },
  { id: '15', name: '根证书模板', type: 'RootCA' },
  { id: '16', name: '缺少成员授权的双证书模板', type: 'DualEntity', conf: JSON.stringify({ dualCert: { signProfileId: '11', encProfileId: '14' } }) }
];

function holdResponse() {
  let release: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { ready, release: () => release() };
}

async function openCertificatePage(page: Page, profilesReady?: Promise<void>) {
  await page.addInitScript(() => localStorage.setItem('Admin-Token', 'fixture-ca-issue-session'));
  await page.routeWebSocket('ws://127.0.0.1:9001', (ws) => ws.close());
  await page.route('**/dev-api/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/dev-api', '');
    if (path === '/ca/v1/profiles/list') await profilesReady;
    const responses: Record<string, unknown> = {
      '/admin/v1/users/profile': {
        id: '1',
        username: 'fixture',
        permissions: [
          'ca:cert:page',
          'ca:cert:issue',
          'ca:cert:issue-dual',
          'ca:root:page',
          'ca:root:detail',
          'ca:profile:list',
          'ca:profile:detail'
        ],
        extValues: { tenantId: '4' }
      },
      '/admin/v1/tenants/4': { name: 'CA', status: -1 },
      '/admin/v1/menus/list-tree-user': [
        {
          path: '/ca',
          name: 'Ca',
          component: 'Layout',
          meta: { title: 'CA' },
          children: [{ path: 'cert', name: 'CaCertManagement', component: 'ca/cert/index', meta: { title: '证书管理' } }]
        }
      ],
      '/ca/v1/roots/page': {
        records: [
          { id: '1', name: 'RSA 测试 CA' },
          { id: '2', name: 'SM2 测试 CA' }
        ],
        total: 2
      },
      '/ca/v1/roots/1': { id: '1', profileIds: ['10', '11', '12', '13', '15', '16'], signerConf: 'algo=SHA256WITHRSA' },
      '/ca/v1/roots/2': { id: '2', profileIds: ['10', '11', '12', '13', '16'], signerConf: 'algo=SM3WITHSM2' },
      '/ca/v1/profiles/list': profiles,
      '/ca/v1/profiles/10': {
        ...profiles[0],
        conf: JSON.stringify({ subject: [{ type: 'DC', minOccurs: 0, maxOccurs: 2 }] })
      },
      '/ca/v1/profiles/11': { ...profiles[1], conf: '{}' },
      '/ca/v1/certs/page': { records: [], total: 0 }
    };
    await route.fulfill({ json: { code: 'OK', data: responses[path] ?? [] } });
  });
  await page.goto('/ca/cert');
}

async function selectCsrSource(page: Page, dialog: Locator) {
  await dialog.locator('.el-form-item').filter({ hasText: 'CSR来源' }).locator('.el-select').click();
  await page.getByRole('option', { name: 'PKCS10 CSR', exact: true }).click();
}

async function openIssueDialog(page: Page, startWithCsr = true) {
  await page.getByRole('button', { name: '签发证书', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '签发证书' });
  if (startWithCsr) await selectCsrSource(page, dialog);
  return dialog;
}

async function selectRoot(page: Page, name: string) {
  await page.getByRole('dialog', { name: '签发证书' }).locator('.el-form-item').filter({ hasText: '根证书' }).locator('.el-select').click();
  await page.getByRole('option', { name, exact: true }).click();
}

const uploadedCsrBase64 = csrWithThreeDc.split('\n').slice(1, -1).join('');

async function mockUsbKey(page: Page) {
  let skfSubject: string | undefined;
  await page.routeWebSocket('ws://127.0.0.1:9001', (ws) => {
    ws.onMessage((message) => {
      const { id, method, params } = JSON.parse(String(message));
      const results: Record<string, unknown> = {
        EnumProvider: ['测试厂商'],
        EnumDevice: ['测试设备'],
        EnumApplication: ['测试应用'],
        CreatePKCS10: { pem: csrWithThreeDc }
      };
      if (method === 'CreatePKCS10') skfSubject = params[3];
      ws.send(JSON.stringify({ id, result: results[method] ?? true }));
    });
  });
  return () => skfSubject;
}

test('USB Key 签发按模板排列输入项并按 Windows 显示顺序编码主题', async ({ page }) => {
  await openCertificatePage(page);
  await page.route('**/ca/v1/profiles/10', (route) =>
    route.fulfill({
      json: {
        code: 'OK',
        data: { ...profiles[0], conf: JSON.stringify({ subject: [{ type: 'CN' }, { type: 'O' }, { type: 'OU' }, { type: 'C' }] }) }
      }
    })
  );
  const readSubject = await mockUsbKey(page);

  const dialog = await openIssueDialog(page, false);
  await selectRoot(page, 'RSA 测试 CA');
  await dialog.getByRole('combobox', { name: /证书模板/ }).click();
  await page.getByRole('option', { name: '设备证书模板', exact: true }).click();
  const subject = dialog.locator('.cert-subject-container');
  await expect(subject.locator('label')).toHaveText(['通用名称(CN)', '组织(O)', '组织单位(OU)', '国家(C)']);
  await subject.getByPlaceholder('请输入通用名称(CN)').fill('Alice');
  await subject.getByPlaceholder('请输入组织(O)').fill('Example');
  await subject.getByPlaceholder('请输入组织单位(OU)').fill('PKI');
  await subject.locator('.el-form-item').filter({ hasText: '国家(C)' }).locator('.el-select').click();
  await page.getByRole('option', { name: '中国 (CN)', exact: true }).click();
  await expect(dialog.getByText('测试应用', { exact: true })).toBeVisible();

  const issued = page.waitForRequest('**/ca/v1/certs/issue');
  await dialog.getByRole('button', { name: '确认签发' }).click();
  expect((await issued).postDataJSON()).toMatchObject({ csrBase64: uploadedCsrBase64 });
  expect(readSubject()).toBe('C=CN,O=Example,OU=PKI,CN=Alice');
});

test('上传 CSR 单证书签发时原样提交 CSR', async ({ page }) => {
  await openCertificatePage(page);
  const dialog = await openIssueDialog(page);
  await selectRoot(page, 'RSA 测试 CA');
  await dialog.getByRole('combobox', { name: /证书模板/ }).click();
  await page.getByRole('option', { name: 'TLS 服务器证书模板', exact: true }).click();
  await dialog.getByPlaceholder('-----BEGIN CERTIFICATE REQUEST----- ...').fill(csrWithThreeDc);

  const issued = page.waitForRequest('**/ca/v1/certs/issue');
  await dialog.getByRole('button', { name: '确认签发' }).click();
  const payload = (await issued).postDataJSON();
  expect(payload.csrBase64).toBe(uploadedCsrBase64);
  expect(payload).not.toHaveProperty('subject');
});

test('已授权的 TLS 配对成员可单独选择，双证书模式仍要求完整授权', async ({ page }) => {
  await openCertificatePage(page);
  const dialog = await openIssueDialog(page);
  await selectRoot(page, 'RSA 测试 CA');
  const select = dialog
    .locator('.el-form-item')
    .filter({ has: page.getByText('证书模板', { exact: true }) })
    .locator('.el-select');
  await select.click();
  await expect(page.getByRole('option')).toHaveText(['设备证书模板', 'TLS 服务器证书模板', 'TLS 服务器加密模板']);
  const profileDetail = page.waitForResponse('**/ca/v1/profiles/11');
  await page.getByRole('option', { name: 'TLS 服务器证书模板', exact: true }).click();
  await profileDetail;
  await expect(select).toContainText('TLS 服务器证书模板');
  await expect(dialog.getByRole('combobox', { name: '加密私钥保护格式' })).toHaveCount(0);

  await expect(dialog.getByRole('radio', { name: '双证书' })).toBeDisabled();
  const sm2Root = holdResponse();
  await page.route('**/ca/v1/roots/2', async (route) => {
    await sm2Root.ready;
    await route.fallback();
  });
  try {
    await selectRoot(page, 'SM2 测试 CA');
    await expect(select).toContainText('请选择模板');
  } finally {
    sm2Root.release();
  }
  await expect(dialog.getByRole('radio', { name: '双证书' })).toBeEnabled();
  await dialog.getByText('双证书', { exact: true }).click();
  await select.click();
  await expect(page.getByRole('option')).toHaveText(['TLS 双证书模板']);
});

for (const scenario of [
  { name: '勾选客户端认证', selected: true, allowed: true },
  { name: 'USB Key 勾选客户端认证', selected: true, allowed: true, usbKey: true },
  { name: '取消客户端认证', selected: false, allowed: true },
  { name: '旧加密模板不允许客户端认证', selected: true, allowed: false }
]) {
  test(`SM2 双证书增强密钥用法 · ${scenario.name}`, async ({ page }) => {
    await openCertificatePage(page);
    for (const id of ['11', '12']) {
      const signing = id === '11';
      const extensions = [
        {
          type: 'KeyUsage',
          inRequest: 'optional',
          keyUsage: {
            usages: [{ required: signing ? ['digitalSignature', 'nonRepudiation'] : ['keyEncipherment', 'dataEncipherment', 'keyAgreement'] }]
          }
        },
        {
          type: 'ExtendedKeyUsage',
          inRequest: 'optional',
          extendedKeyUsage: { required: ['serverAuth'], optional: signing || scenario.allowed ? ['clientAuth'] : [] }
        }
      ];
      const conf = JSON.stringify({ subject: [{ type: 'CN' }], extensions });
      await page.route(`**/ca/v1/profiles/${id}`, (route) => route.fulfill({ json: { code: 'OK', data: { id, conf } } }));
    }
    if (scenario.usbKey) await mockUsbKey(page);
    const dialog = await openIssueDialog(page, !scenario.usbKey);
    await selectRoot(page, 'SM2 测试 CA');
    await dialog.getByText('双证书', { exact: true }).click();
    await dialog.getByRole('combobox', { name: /证书模板/ }).click();
    await page.getByRole('option', { name: 'TLS 双证书模板', exact: true }).click();
    const clientAuth = dialog.getByRole('checkbox', { name: '客户端身份验证' });
    await expect(clientAuth).not.toBeChecked();
    const label = dialog.getByText('客户端身份验证', { exact: true });
    await label.click();
    await expect(clientAuth).toBeChecked();
    if (!scenario.selected) await label.click();
    if (!scenario.allowed) await expect(dialog.getByText(/加密模板未开放客户端身份验证/)).toBeVisible();
    if (scenario.usbKey) {
      await dialog.getByPlaceholder('请输入通用名称(CN)').fill('server.example.test');
      await expect(dialog.getByText('测试应用', { exact: true })).toBeVisible();
    } else {
      await dialog.getByPlaceholder('-----BEGIN CERTIFICATE REQUEST----- ...').fill(csrWithThreeDc);
    }
    const issued = page.waitForRequest('**/ca/v1/certs/issue-dual');
    await dialog.getByRole('button', { name: '确认签发' }).click();
    const payload = (await issued).postDataJSON();
    expect(payload.storageType).toBe(scenario.usbKey ? 'USB_KEY' : 'FILE');
    const signing = JSON.parse(payload.signExtensions);
    const encryption = JSON.parse(payload.encExtensions);
    expect(signing[0].keyUsage.usages).toEqual(['digitalSignature', 'nonRepudiation']);
    expect(encryption[0].keyUsage.usages).toEqual(['keyEncipherment', 'dataEncipherment', 'keyAgreement']);
    expect(signing[1].extendedKeyUsage.usages).toEqual(scenario.selected ? ['serverAuth', 'clientAuth'] : ['serverAuth']);
    expect(encryption[1].extendedKeyUsage.usages).toEqual(scenario.selected && scenario.allowed ? ['serverAuth', 'clientAuth'] : ['serverAuth']);
  });
}

for (const format of [
  { code: 'GMT_0009', standard: 'GM/T 0009-2023', option: '通用 SM2 数字信封（GM/T 0009-2023）', file: 'enc.gmt0009.der' },
  { code: 'GMT_0016', standard: 'GM/T 0016-2023', option: 'UKey 导入（GM/T 0016-2023，SKF）', file: 'enc.gmt0016.blob' }
]) {
  test(`SM2 双证书 CSR 签发交付 ${format.standard}`, async ({ page }) => {
    await openCertificatePage(page);
    const envelope = Buffer.from([0x02, 0x00, 0xff, 0xa1]);
    await page.route('**/ca/v1/certs/issue-dual', (route) =>
      route.fulfill({
        json: {
          code: 'OK',
          data: {
            cert: 'fixture signing certificate',
            encryptionCert: 'fixture encryption certificate',
            encryptionPrivateKey: envelope.toString('base64'),
            envelopeFormat: format.code,
            envelopeVersion: 2023
          }
        }
      })
    );
    const startWithCsr = format.code === 'GMT_0009';
    const dialog = await openIssueDialog(page, startWithCsr);
    await selectRoot(page, 'SM2 测试 CA');
    await dialog.getByText('双证书', { exact: true }).click();
    const csrSection = dialog.locator('.form-section').filter({ has: page.getByText('PKCS10 CSR 内容', { exact: true }) });
    const envelopeSelect = csrSection.locator('.el-form-item').filter({ has: page.getByText('加密私钥保护格式', { exact: true }) });
    if (startWithCsr) await expect(envelopeSelect).toBeVisible();
    else await expect(envelopeSelect).toHaveCount(0);

    const templateSelect = dialog
      .locator('.el-form-item')
      .filter({ has: page.getByText('证书模板', { exact: true }) })
      .locator('.el-select');
    await templateSelect.click();
    await page.getByRole('option', { name: 'TLS 双证书模板', exact: true }).click();
    if (!startWithCsr) {
      await selectCsrSource(page, dialog);
      await expect(dialog.locator('.el-form-item').filter({ hasText: '根证书' })).toContainText('SM2 测试 CA');
      await expect(templateSelect).toContainText('TLS 双证书模板');
    }
    await expect(envelopeSelect).toContainText('通用 SM2 数字信封（GM/T 0009-2023）');
    if (format.code === 'GMT_0016') {
      await envelopeSelect.locator('.el-select').click();
      await page.getByRole('option', { name: format.option, exact: true }).click();
    }
    await dialog.getByPlaceholder('-----BEGIN CERTIFICATE REQUEST----- ...').fill(csrWithThreeDc);
    const issued = page.waitForRequest('**/ca/v1/certs/issue-dual');
    await dialog.getByRole('button', { name: '确认签发' }).click();
    expect((await issued).postDataJSON()).toMatchObject({ keyGenStrategy: 'KMC', storageType: 'FILE', encryptionKeyFormat: format.code });

    const result = page.getByRole('dialog', { name: '证书操作结果' });
    await expect(result.getByText(format.standard, { exact: true })).toBeVisible();
    const keyDownload = page.waitForEvent('download');
    await result.getByRole('button', { name: '下载加密私钥', exact: true }).click();
    const keyFile = await keyDownload;
    expect(keyFile.suggestedFilename().endsWith(`_${format.file}`)).toBe(true);
    expect(await readFile(await keyFile.path())).toEqual(envelope);

    const zipDownload = page.waitForEvent('download');
    await result.getByRole('button', { name: 'ZIP 打包下载', exact: true }).click();
    const zip = await readFile(await (await zipDownload).path());
    expect(zip.includes(Buffer.concat([Buffer.from(format.file), envelope]))).toBe(true);
  });
}

test('证书签发页手工录入通用子 CA 主题时采用 Windows 顺序', async ({ page }) => {
  const genericSubCa = {
    id: '17',
    name: 'SubCA证书模板',
    type: 'SubCA',
    conf: JSON.stringify({
      certLevel: 'SubCA',
      subject: [{ type: 'C' }, { type: 'O' }, { type: 'OU' }, { type: 'DC', minOccurs: 0, maxOccurs: 2 }, { type: 'CN' }]
    })
  };
  await openCertificatePage(page);
  await page.route('**/ca/v1/roots/1', (route) =>
    route.fulfill({ json: { code: 'OK', data: { id: '1', profileIds: ['17'], signerConf: 'algo=SHA256WITHRSA' } } })
  );
  await page.route('**/ca/v1/profiles/17', (route) => route.fulfill({ json: { code: 'OK', data: genericSubCa } }));
  await page.route('**/ca/v1/profiles/list', (route) => route.fulfill({ json: { code: 'OK', data: [genericSubCa] } }));
  await page.reload();

  await page.getByRole('button', { name: '签发证书', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '签发证书' });
  await selectRoot(page, 'RSA 测试 CA');
  await dialog
    .locator('.el-form-item')
    .filter({ has: page.getByText('证书模板', { exact: true }) })
    .locator('.el-select')
    .click();
  await page.getByRole('option', { name: genericSubCa.name, exact: true }).click();
  await expect(dialog.locator('.cert-subject-container label')).toHaveText(['通用名称(CN)', '组织单位(OU)', '组织(O)', '域名组件(DC)', '国家(C)']);
});

test('模板列表晚于根 CA 授权返回时也会更新单证书选项', async ({ page }) => {
  const profilesResponse = holdResponse();
  await openCertificatePage(page, profilesResponse.ready);
  const dialog = await openIssueDialog(page);
  try {
    await selectRoot(page, 'SM2 测试 CA');
    await expect(dialog.getByRole('radio', { name: '双证书' })).toBeEnabled();
  } finally {
    profilesResponse.release();
  }
  await dialog
    .locator('.el-form-item')
    .filter({ has: page.getByText('证书模板', { exact: true }) })
    .locator('.el-select')
    .click();
  await expect(page.getByRole('option', { name: '设备证书模板', exact: true })).toBeVisible();
});

for (const scenario of [
  { name: '单证书签发成功后回到首页并标记新证书', dual: false, success: true },
  { name: '双证书签发成功后回到首页并标记两张证书', dual: true, success: true },
  { name: '签发失败后保留原筛选和页码', dual: false, success: false }
]) {
  test(scenario.name, async ({ page }) => {
    await openCertificatePage(page);
    const previousCert = { id: '1', serialNumber: 'AA', subject: 'CN=原有证书' };
    const issuedCerts = [{ id: '963006262335496193', serialNumber: 'BC', subject: 'CN=本次签发证书' }];
    if (scenario.dual) issuedCerts.push({ id: '963006262335496194', serialNumber: 'CD', subject: 'CN=本次签发加密证书' });
    let issued = false;
    await page.route('**/ca/v1/certs/page', async (route) => {
      const { pageIndex, subject, serialNumber } = route.request().postDataJSON();
      const showIssued = issued && pageIndex === 0 && !subject && !serialNumber;
      const records = showIssued ? [...issuedCerts, previousCert] : [previousCert];
      await route.fulfill({ json: { code: 'OK', data: { records, total: 21 } } });
    });
    await page.route(`**/ca/v1/certs/${scenario.dual ? 'issue-dual' : 'issue'}`, async (route) => {
      if (!scenario.success) {
        await route.fulfill({ json: { code: 'P_FIXTURE_INVALID', msg: '测试签发失败' } });
        return;
      }
      issued = true;
      await route.fulfill({
        json: {
          code: 'OK',
          data: {
            cert: 'fixture certificate',
            certId: issuedCerts[0].id,
            serialNumber: issuedCerts[0].serialNumber,
            ...(scenario.dual && {
              encryptionCert: 'fixture encryption certificate',
              encryptionCertId: issuedCerts[1].id,
              encryptionSerialNumber: issuedCerts[1].serialNumber,
              encryptionPrivateKey: 'AQID'
            })
          }
        }
      });
    });

    const subjectSearch = page.getByPlaceholder('请输入证书主题');
    const serialSearch = page.getByPlaceholder('请输入序列号');
    await subjectSearch.fill('原有证书');
    await serialSearch.fill('AA');
    await page.getByRole('button', { name: '搜索', exact: true }).click();
    await page.locator('.el-pager').getByText('2', { exact: true }).click();
    await expect(page.locator('.el-pager .is-active')).toHaveText('2');

    const dialog = await openIssueDialog(page);
    await selectRoot(page, scenario.dual ? 'SM2 测试 CA' : 'RSA 测试 CA');
    if (scenario.dual) await dialog.getByText('双证书', { exact: true }).click();
    await dialog
      .locator('.el-form-item')
      .filter({ has: page.getByText('证书模板', { exact: true }) })
      .locator('.el-select')
      .click();
    await page.getByRole('option', { name: scenario.dual ? 'TLS 双证书模板' : 'TLS 服务器证书模板', exact: true }).click();
    await dialog.getByPlaceholder('-----BEGIN CERTIFICATE REQUEST----- ...').fill(csrWithThreeDc);
    await dialog.getByRole('button', { name: '确认签发' }).click();

    if (!scenario.success) {
      await expect(page.getByRole('heading', { name: '测试签发失败' })).toBeVisible();
      await dialog.getByRole('button', { name: '关闭此对话框' }).click();
      await expect(subjectSearch).toHaveValue('原有证书');
      await expect(serialSearch).toHaveValue('AA');
      await expect(page.locator('.el-pager .is-active')).toHaveText('2');
      return;
    }

    const result = page.getByRole('dialog', { name: '证书操作结果' });
    await expect(result).toBeVisible();
    if (scenario.dual) {
      await expect(result.getByText('双证书已签发，CA 服务未返回所选的 GM/T 0009-2023 加密私钥保护格式。')).toBeVisible();
      await expect(result.getByRole('button', { name: '下载加密私钥 (BASE64)' })).toBeVisible();
    }
    await result.getByRole('button', { name: '关闭此对话框' }).click();
    await expect(subjectSearch).toHaveValue('');
    await expect(serialSearch).toHaveValue('');
    await expect(page.locator('.el-pager .is-active')).toHaveText('1');
    for (const cert of issuedCerts) {
      await expect(page.getByRole('row', { name: new RegExp(cert.subject) }).getByText('刚签发')).toBeVisible();
    }
    await expect(page.getByRole('row', { name: /CN=原有证书/ }).getByText('刚签发')).toHaveCount(0);
  });
}

async function selectDeviceTemplate(page: Page) {
  await selectRoot(page, 'RSA 测试 CA');
  const dialog = page.getByRole('dialog', { name: '签发证书' });
  await dialog
    .locator('.el-form-item')
    .filter({ has: page.getByText('证书模板', { exact: true }) })
    .locator('.el-select')
    .click();
  const profileDetail = page.waitForResponse('**/ca/v1/profiles/10');
  await page.getByRole('option', { name: '设备证书模板', exact: true }).click();
  await profileDetail;
}

test('手工录入可按模板增减 DC 输入框', async ({ page }) => {
  await openCertificatePage(page);
  await page.getByRole('button', { name: '签发证书', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '签发证书' });
  await selectDeviceTemplate(page);

  const inputs = dialog.getByPlaceholder('请输入域名组件(DC)');
  const add = dialog.getByRole('button', { name: '添加 DC' });
  await expect(inputs).toHaveCount(1);
  await inputs.first().fill('dev');
  await add.click();
  await expect(inputs).toHaveCount(2);
  await inputs.last().fill('example');
  await expect(add).toBeDisabled();

  await dialog.getByRole('button', { name: '删除此 DC' }).click();
  await expect(inputs).toHaveCount(1);
  await expect(inputs.first()).toHaveValue('dev');
  await expect(add).toBeEnabled();
});

test('只读展示 CSR 里的 DC，并阻止超过模板上限的签发', async ({ page }) => {
  await openCertificatePage(page);
  const dialog = await openIssueDialog(page);
  await selectDeviceTemplate(page);

  let issued = false;
  await page.route('**/ca/v1/certs/issue', (route) => {
    issued = true;
    return route.abort();
  });
  await dialog.getByPlaceholder('-----BEGIN CERTIFICATE REQUEST----- ...').fill(csrWithThreeDc);
  await expect(dialog.locator('.el-descriptions__content')).toHaveText(['dev', 'example', 'org']);
  const message = 'CSR 中有 3 个 DC，模板最多允许 2 个';
  await expect(dialog.getByText(message, { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '确认签发' }).click();
  await expect(page.locator('.el-message').getByText(message, { exact: true })).toBeVisible();
  expect(issued).toBe(false);
});

test('签发按 OID 识别备用名称，禁止的扩展不会由页面提交', async ({ page }) => {
  await openCertificatePage(page);
  const extensions = [
    { type: { oid: '2.5.29.17' }, inRequest: 'required', subjectAltName: { modes: ['otherName', 'ediPartyName', 'x400Address'] } },
    { type: 'KeyUsage', inRequest: 'forbidden', required: true, keyUsage: { usages: [{ required: ['digitalSignature'] }] } }
  ];
  await page.route('**/ca/v1/profiles/10', (route) =>
    route.fulfill({ json: { code: 'OK', data: { ...profiles[0], conf: JSON.stringify({ subject: [{ type: 'CN' }], extensions }) } } })
  );
  const dialog = await openIssueDialog(page);
  await selectRoot(page, 'RSA 测试 CA');
  await dialog.getByRole('combobox', { name: /证书模板/ }).click();
  await page.getByRole('option', { name: '设备证书模板', exact: true }).click();
  await dialog.getByPlaceholder('-----BEGIN CERTIFICATE REQUEST----- ...').fill(csrWithThreeDc);
  await dialog.getByPlaceholder(/OID=文本/).fill('1.2.3.4=alice');
  await expect(dialog.getByRole('checkbox', { name: '数字签名' })).toHaveCount(0);
  const request = page.waitForRequest('**/ca/v1/certs/issue');
  await dialog.getByRole('button', { name: '确认签发' }).click();
  const payload = (await request).postDataJSON();
  expect(JSON.parse(payload.extensions)).toEqual([
    expect.objectContaining({ subjectAltName: { names: [{ type: 'otherName', value: '1.2.3.4=alice' }] } })
  ]);
});
