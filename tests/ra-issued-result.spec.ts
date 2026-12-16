import { expect, test, type Page } from '@playwright/test';
import { compileScript, compileStyle, compileTemplate, parse } from '@vue/compiler-sfc';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileString } from 'sass';
import ts from 'typescript';

test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const directory = 'src/views/ra/issue';
const issue = parse(readFileSync(directory + '/index.vue', 'utf8')).descriptor;
const resultTemplate = issue.template!.content.match(/<el-dialog\s+v-model="issueResultOpen"[\s\S]*?<\/el-dialog>/)![0];
const content = parse(readFileSync(directory + '/IssuedCertificateContent.vue', 'utf8')).descriptor;
const script = compileScript(content, {
  id: 'data-v-issued-content',
  inlineTemplate: true,
  templateOptions: { scoped: true }
});
const contentScript = ts.transpileModule(script.content, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;

function style(source: string, id: string) {
  return compileStyle({ source: compileString(source).css, filename: id + '.vue', id: 'data-v-' + id, scoped: true }).code;
}

const resultStyles = issue.styles[0].content.split('.ra-cert-issue-page {')[0];
const certificate = '-----BEGIN CERTIFICATE-----\n' + 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=\n'.repeat(24) + '-----END CERTIFICATE-----';
const encryptedCertificate = certificate.replaceAll('QUJD', 'RU5D');

async function mountResult(page: Page, fields: Record<string, unknown>, kmcResult?: { id: number }, kind = 'cert_apply') {
  await page.setContent('<div id="app"></div>');
  await page.addScriptTag({ path: 'node_modules/vue/dist/vue.global.prod.js' });
  await page.addScriptTag({ path: 'node_modules/element-plus/dist/index.full.min.js' });
  await page.addScriptTag({ path: 'node_modules/@element-plus/icons-vue/dist/index.iife.min.js' });
  await page.addStyleTag({ path: 'node_modules/element-plus/dist/index.css' });
  await page.addStyleTag({ content: style(resultStyles, 'issue-result') + style(content.styles[0].content, 'issued-content') });
  await page.addScriptTag({
    content: `
    const component = {};
    new Function('require', 'exports', ${JSON.stringify(contentScript)})(() => Vue, component);
    component.default.__scopeId = 'data-v-issued-content';
    window.actions = [];
    const record = (type, count = 0) => (...args) => window.actions.push([type, ...args.slice(0, count)]);
    window.result = Vue.createApp({
      __scopeId: 'data-v-issue-result',
      template: ${JSON.stringify(resultTemplate)},
      data: () => ({
        issueResultOpen: true,
        issueResult: ${JSON.stringify({ certId: 7, serialNumber: 'AB12', cert: certificate, subject: 'CN=fa-w-vw.example.test', ...fields })},
        issueResultType: ${JSON.stringify(kind)},
        issueResultLabel: '签发',
        issuedDates: { notBefore: '2026-12-01 09:00:00', notAfter: '2028-12-01 09:00:00' },
        issueResultStorageInfo: { application: 'USBKey 应用', container: '签名容器' },
        issueResultEncStorageInfo: { application: 'USBKey 应用', container: '加密容器' },
        renewalRaDownloadStatus: 'idle',
        kmcResult: ${JSON.stringify(kmcResult ?? null)},
        canSyncIntranet: true, resultZipLoading: false, encryptionKeyLoading: false, kmcP12Loading: false,
        signContentExpanded: false, encryptionContentExpanded: false,
        resultDownloadFormats: ['pem', 'cer', 'der', 'crt', 'p7b'].map(format => ({ format, label: format.toUpperCase() })),
        resultZipFormats: ['pem', 'cer', 'der', 'crt']
      }),
      computed: {
        hasEncryptionResult() { return this.issueResult.encCertId != null || Boolean(this.issueResult.encCert); },
        canDownloadEncryptionP12() { return this.issueResult.encCertId != null && this.kmcResult?.id === this.issueResult.encCertId; },
        showDualClientHint() { return this.issueResultType !== 'cert_renewal' && this.hasEncryptionResult && this.issueResult.encStorageType === 'KMC'; }
      },
      methods: {
        resetResultContent() { this.signContentExpanded = this.encryptionContentExpanded = false; },
        formatCertificateSubject: value => value, parseTime: value => value,
        copyCert: record('copy', 1), downloadResultCertificate: record('download', 4), downloadKmcResult: record('kmc'),
        downloadResultEncryptionKey: record('key'), downloadKeyStore: record('keystore'), downloadResultZip: record('zip', 1),
        downloadResultPemChain: record('chain'), openIntranetCertLedger: record('sync')
      }
    }).component('IssuedCertificateContent', component.default)
      .component('RaIssueNotificationButton', { template: '<el-button>发送签发通知</el-button>' })
      .component('Document', ElementPlusIconsVue.Document)
      .component('Lock', ElementPlusIconsVue.Lock)
      .component('ArrowDown', ElementPlusIconsVue.ArrowDown)
      .component('Download', ElementPlusIconsVue.Download)
      .component('CopyDocument', ElementPlusIconsVue.CopyDocument)
      .component('DocumentAdd', ElementPlusIconsVue.DocumentAdd)
      .use(ElementPlus).mount('#app');
  `
  });
  return page.getByRole('dialog', { name: '证书签发结果' });
}

const dualResult = { storageType: 'CLIENT', encStorageType: 'KMC', encCertId: 8, encCert: encryptedCertificate, encSerialNumber: 'AB34' };

test('dual result aligns the three full download buttons and expands each certificate independently', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const dialog = await mountResult(page, dualResult, { id: 8 });
  await expect(dialog.getByText(/签名证书私钥由客户端持有/)).toBeVisible();
  const buttons = ['下载签名证书', '下载加密证书', 'ZIP打包下载'];
  const rects = await Promise.all(buttons.map((name) => dialog.getByRole('button', { name, exact: true }).boundingBox()));
  expect(rects.map((rect) => [rect!.x, rect!.width, rect!.height])).toEqual(rects.map(() => [rects[0]!.x, 156, 32]));
  const cards = dialog.locator('.issue-result-card');
  const signing = cards.nth(0).getByRole('textbox', { name: '证书内容' });
  const encryption = cards.nth(1).getByRole('textbox', { name: '证书内容' });
  await expect(signing).toHaveValue(certificate);
  await expect(encryption).toHaveValue(encryptedCertificate);
  await expect(signing).toHaveCSS('height', '88px');
  if (process.env.FAW_ISSUED_RESULT_SCREENSHOTS) {
    await dialog.screenshot({ path: join(process.env.FAW_ISSUED_RESULT_SCREENSHOTS, 'dual-result.png') });
  }

  await cards.nth(0).getByRole('button', { name: '展开全文' }).click();
  await expect(signing).toHaveCSS('height', '240px');
  await expect(encryption).toHaveCSS('height', '88px');
  await dialog.getByRole('button', { name: '复制签名证书' }).click();
  await dialog.getByRole('button', { name: '复制加密证书' }).click();
  await dialog.getByRole('button', { name: '下载加密证书 P12' }).click();
  await dialog.getByRole('button', { name: '下载加密私钥' }).click();
  await dialog.getByRole('button', { name: 'ZIP打包下载' }).click();
  await page.getByRole('menuitem', { name: 'CRT', exact: true }).click();
  await dialog.getByRole('button', { name: '下载证书链' }).click();
  const actions = await page.evaluate(() => (window as Window & { actions?: unknown }).actions);
  expect(actions).toEqual([['copy', certificate], ['copy', encryptedCertificate], ['kmc'], ['key'], ['zip', 'crt'], ['chain']]);

  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.evaluate(() => {
    (window as Window & { result: { issueResultOpen: boolean } }).result.issueResultOpen = true;
  });
  await expect(signing).toHaveCSS('height', '88px');
});

for (const scenario of [
  { label: 'RSA 单证 CSR', fields: { storageType: 'CLIENT' }, pfx: true },
  { label: 'SM2 单证 CSR', fields: { storageType: 'CLIENT' }, pfx: true },
  { label: 'SM2 单证 USBKey', fields: { storageType: 'USB_KEY' }, storage: '签名容器', pfx: true },
  {
    label: 'USBKey 双证',
    fields: { storageType: 'USB_KEY', encStorageType: 'USB_KEY', encCertId: 8, encCert: encryptedCertificate },
    storage: '加密容器',
    kmc: { id: 8 },
    pfx: false,
    dual: true
  },
  { label: '签发到 P12 文件', fields: { storageType: 'RA', fileName: 'issued.p12', fileBase64: 'QUJD' }, download: '下载 P12', pfx: true },
  {
    label: 'SM2 双证签发到 P12 文件',
    fields: { ...dualResult, storageType: 'RA', fileName: 'issued.p12', fileBase64: 'QUJD' },
    kmc: { id: 8 },
    download: '下载签名证书 P12',
    pfx: false,
    dual: true
  },
  {
    label: 'KMC 托管单证 USBKey',
    fields: { storageType: 'USB_KEY', encStorageType: 'USB_KEY' },
    kmc: { id: 7 },
    download: '下载 P12',
    pfx: false
  },
  {
    label: '员工 PFX 续期结果',
    fields: { storageType: 'EMPLOYEE_PFX' },
    kind: 'cert_renewal',
    storage: '续期证书已生成。可在员工证书台账下载新版本 PFX。',
    pfx: true
  }
]) {
  test(scenario.label + '使用对应结果操作', async ({ page }) => {
    const dialog = await mountResult(page, scenario.fields, scenario.kmc, scenario.kind);
    await expect(dialog.locator('.issue-result-card')).toHaveCount(scenario.dual ? 2 : 1);
    if (scenario.storage) await expect(dialog.getByText(scenario.storage, { exact: true })).toBeVisible();
    const download = dialog.getByRole('button', { name: scenario.download || '下载 P12', exact: true });
    await expect(download).toHaveCount(scenario.download ? 1 : 0);
    await expect(dialog.getByRole('button', { name: '下载加密私钥' })).toHaveCount(scenario.dual && scenario.kmc ? 1 : 0);
    if (process.env.FAW_ISSUED_RESULT_SCREENSHOTS && scenario.label === 'RSA 单证 CSR') {
      await dialog.screenshot({ path: join(process.env.FAW_ISSUED_RESULT_SCREENSHOTS, 'single-result.png') });
    }
    await dialog.getByRole('button', { name: scenario.dual ? '下载签名证书' : '下载证书', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'PFX 证书包' })).toHaveCount(scenario.pfx ? 1 : 0);
    await page.getByRole('menuitem', { name: 'CER', exact: true }).click();
    const actions = await page.evaluate(() => (window as Window & { actions?: unknown }).actions);
    expect(actions).toEqual([['download', 7, certificate, 'AB12', 'cer']]);
  });
}

test('narrow viewport wraps actions and keeps the footer outside the certificate scroll area', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const dialog = await mountResult(page, dualResult, { id: 8 });
  const body = dialog.locator('.el-dialog__body');
  await expect(dialog.getByRole('button', { name: '关闭', exact: true })).toBeInViewport();
  const dimensions = await body.evaluate((element) => ({
    client: element.clientWidth,
    width: element.scrollWidth,
    height: element.clientHeight,
    content: element.scrollHeight
  }));
  expect(dimensions.width).toBeLessThanOrEqual(dimensions.client);
  expect(dimensions.content).toBeGreaterThan(dimensions.height);
  const close = dialog.getByRole('button', { name: '关闭', exact: true });
  const footerOffset = () =>
    close.evaluate((element) => {
      const dialog = element.closest('.el-dialog')!;
      return dialog.getBoundingClientRect().bottom - element.getBoundingClientRect().bottom;
    });
  const before = await footerOffset();
  await body.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  expect(await footerOffset()).toBeCloseTo(before, 0);
});


test('USB and file issuance carry the selected signing key size and keep CSR and KMC parameters separate', async () => {
  const filename = directory + '/index.vue';
  const compiled = compileScript(issue, { id: 'signing-parameters' });
  expect(compileTemplate({ source: issue.template!.content, filename, id: 'signing-parameters',
    compilerOptions: { bindingMetadata: compiled.bindings } }).errors).toEqual([]);
  const params = issue.template!.content.slice(issue.template!.content.indexOf('class="issue-info-grid issue-validity-grid"'),
    issue.template!.content.indexOf('class="csr-form-item"'));
  expect(params).toMatch(/生效时间[\s\S]*有效期[\s\S]*模板上限[\s\S]*签发CA到期时间[\s\S]*密钥算法[\s\S]*label="到期时间"/);

  expect(params).toContain('v-if="issueValidityPreview.expiry" label="到期时间"');

  const source = issue.scriptSetup!.content;
  const fn = ts.transpileModule(source.slice(source.indexOf('function submitIssue()'), source.indexOf('function closeIssueDialog')),
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const init = new Function('context', `with (context) { ${fn}; return submitIssue; }`);
  for (const scenario of [
    { source: 'usb_key', algorithm: 'RSA', size: 4096 },
    { source: 'usb_key', algorithm: 'SM2', size: 256 },
    { source: 'usb_key', algorithm: 'SM2', size: 256, sm2Kmc: true },
    { source: 'usb_key', algorithm: 'SM2', size: 256, sm2Kmc: true, importDenied: true },
    { source: 'usb_key', algorithm: 'SM2', size: 256, sm2Kmc: true, certImportDenied: true, refreshDenied: true },
    { source: 'usb_key', algorithm: 'SM2', size: 256, sm2Kmc: true, caDenied: true },
    { source: 'usb_key', algorithm: 'SM2', size: 256, sm2Kmc: true, unknownResult: true },
    { source: 'file', algorithm: 'SM2', size: 256, sm2Kmc: true },
    { source: 'file', algorithm: 'RSA', size: 4096 },
    { source: 'usb_key', algorithm: 'RSA', size: 4096, denied: true },
    { source: 'usb_key', algorithm: 'RSA', size: 4096, empty: true },
    { source: 'csr' },
    { source: 'file', kmc: true, algorithm: 'RSA', size: 4096 }
  ]) {
    let submission: Promise<void> | undefined;
    const calls: any[] = [];
    const errors: string[] = [];
    const keys: any[][] = [];
    const imports: any[][] = [];
    const stop = new Error('stop after request capture');
    let refreshes = 0;
    const issueOpen = { value: true }, issueResultOpen = { value: false };
    const submit = init({
      current: { value: { businessType: 'cert_apply', businessId: 1,
        generatedKeyOptions: scenario.algorithm ? { algorithm: scenario.algorithm, sizes: [scenario.size] } : undefined } },
      issueFormRef: { value: { validate: (callback: any) => (submission = callback(true)) } },
      issueForm: { issueType: scenario.source, generatedKeySize: scenario.size, kmcKeySize: scenario.size,
        provider: 'GM3000', device: 'Device', appName: 'App', containerName: 'Container', pin: 'test', csr: 'existing-csr',
        fileFormat: 'PKCS12', filePassword: 'test-only' },
      isPostQuantumUpdate: { value: false }, isCertUpdate: { value: false }, isRsaKmcEncryption: { value: !!scenario.kmc },
      isSm2KmcSingle: { value: !!scenario.sm2Kmc },
      issueKeyOptions: { value: { choices: scenario.algorithm ? [{ keyAlgorithm: scenario.algorithm, keySize: scenario.size }] : [] } },
      showGeneratedKeySize: { value: !scenario.kmc && scenario.source !== 'csr' }, generatedKeySizeError: { value: '' },
      validateIssueExtensions: () => true, getIssueValidity: () => ({}), issueValidityRequest: () => ({}),
      resolveIssueSubject: () => 'CN=Fixture', buildIssueExtensionsPayload: () => undefined,
      rsaKmcKeyRequest: () => ({ keyAlgorithm: 'RSA', keySize: 4096 }),
      submitLoading: { value: false }, issueStep: { value: '' },
      withTimeout: (promise: Promise<any>) => promise,
      getSkfClient: async () => ({ createPKCS10: async (...args: any[]) => {
        keys.push(args);
        if (scenario.denied) throw new Error('设备不支持该长度');
        return { pem: scenario.empty ? '' : 'mock-device-csr' };
      }, importKeyPair: async (...args: any[]) => {
        imports.push(['key', ...args]);
        return !scenario.importDenied;
      },
        importCertificate: async (...args: any[]) => {
          imports.push(['certificate', ...args]);
          if (scenario.certImportDenied) throw new Error('设备拒绝写入证书');
          return true;
        } }),
      ElMessage: { error: (message: string) => errors.push(message) },
      issueRaCert: async (_type: string, _id: number, request: unknown) => {
        calls.push(request);
        if (scenario.sm2Kmc && scenario.source === 'usb_key') {
          if (scenario.caDenied) throw stop;
          if (scenario.unknownResult) return { data: { cert: 'incomplete-response' } };
          return { data: { certId: 1, cert: 'sm2-cert', encryptionPrivateKey: 'skf-blob' } };
        }
        throw stop;
      },
      kmcIssuedCertificate: () => ({ id: 1 }),
      issueResultType: {}, renewalRaDownloadStatus: {}, kmcResult: {}, issueResult: {},
      isCertReissue: { value: false }, proxy: undefined, issueOpen, issueResultOpen,
      getList: async () => { refreshes++; if (scenario.refreshDenied) throw new Error('列表刷新失败'); }
    });
    submit();
    if (scenario.source === 'usb_key') {
      if (scenario.denied || scenario.empty) {
        await submission;
        expect(calls).toEqual([]);
        expect(errors[0]).toMatch(/RSA 4096.*(设备不支持该长度|设备未返回 CSR)/);
      } else {
        if (scenario.caDenied || scenario.unknownResult) {
          if (scenario.caDenied) await expect(submission).rejects.toBe(stop);
          else await expect(submission).rejects.toThrow('未收到完整的签发结果');
          expect(imports).toEqual([]);
          expect(errors).toEqual([]);
          expect(refreshes).toBe(0);
          expect(issueOpen.value).toBe(true);
        } else if (scenario.sm2Kmc) {
          await submission;
          expect(imports).toEqual([
            ['key', 'GM3000', 'Device', 'App', 'Container', 'SM2', 'skf-blob', '', 'ECB', 'test'],
            ...(scenario.importDenied ? [] : [['certificate', 'GM3000', 'Device', 'App', 'Container', false, 'sm2-cert', 'test']])
          ]);
          expect(refreshes).toBe(1);
          expect(issueOpen.value).toBe(false);
          if (scenario.importDenied || scenario.certImportDenied) {
            expect(errors).toEqual([scenario.importDenied
              ? '证书已签发，但写入USB Key失败：USB Key 未能导入 SM2 加密密钥对'
              : '证书已签发，但写入USB Key失败：设备拒绝写入证书']);
            expect(issueResultOpen.value).toBe(false);
          } else expect(issueResultOpen.value).toBe(true);
        } else await expect(submission).rejects.toBe(stop);
        expect(calls[0].csr).toBe('mock-device-csr');
      }
      expect(keys[0].slice(4, 6)).toEqual([scenario.algorithm, scenario.size]);
    } else {
      await expect(submission).rejects.toBe(stop);
      expect(keys).toEqual([]);
      if (scenario.sm2Kmc) expect(calls[0].csr).toBeUndefined();
    }
    if (!scenario.denied && !scenario.empty) {
      expect(calls[0].keyAlgorithm).toBe(scenario.algorithm);
      expect(calls[0].keySize).toBe(scenario.size);
    }
  }
});
