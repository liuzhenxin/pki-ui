import { readFileSync } from 'node:fs';
import { compileScript, parse } from '@vue/compiler-sfc';
import ts from 'typescript';
import * as vue from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { normalizeOcspCaId, normalizeOptionalOcspId } from '../../src/utils/ocspIdentifier';
import { unwrapNullableOcspData } from '../../src/api/ocsp/common';

const largeCaId = '9007199254740993';
const responderId = '9223372036854775807';
const issuerPem = '-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----';
const draft = (version: number, extras: Record<string, unknown> = {}) => ({
  caId: largeCaId,
  version,
  issuerPem,
  sourceConfigured: version > 1,
  sampleConfigured: version > 1,
  ...extras
});

const setupWizard = (api: Record<string, unknown>, initialSelection = '') => {
  const path = new URL('../../src/views/ocsp/components/ServiceCaWizard.vue', import.meta.url);
  const script = compileScript(parse(readFileSync(path, 'utf8')).descriptor, { id: 'service-ca-wizard' }).content;
  const compiled = ts.transpileModule(script, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports: any = {};
  const requireMock = (name: string) => {
    if (name === 'vue') return { ...vue, watch: () => {} };
    if (name === 'element-plus') return { ElMessage: { error: vi.fn(), success: vi.fn(), info: vi.fn() } };
    if (name === '@/utils/ocspIdentifier') return { normalizeOcspCaId, normalizeOptionalOcspId };
    if (name === '@/plugins/auth') return { default: { hasPermi: () => true, hasPermiAnd: () => true } };
    if (name === '@/api/ocsp/serviceCa' || name === '@/api/ocsp/responder') return api;
    return { default: {} };
  };
  new Function('require', 'exports', compiled)(requireMock, exports);
  return exports.default.setup({ modelValue: true, initialSelection }, { expose: () => {}, emit: () => {} });
};

describe('service CA onboarding', () => {
  it('keeps credentials when switching from the CA archive to a dedicated OCSP mirror', async () => {
    const saveServiceCaDraft = vi.fn().mockResolvedValue(draft(2, { responderId }));
    const wizard = setupWizard({ saveServiceCaDraft });
    wizard.draft.value = draft(1);
    Object.assign(wizard.form, { caId: largeCaId, issuerPem, sourceCaId: '71', sampleSerialHex: 'ab', responderId });
    expect(wizard.form.db.archiveCertTable).toBe('ca_archive_cert');
    Object.assign(wizard.form.db, { url: 'jdbc:mysql://example.invalid/status', username: 'reader', passwordRef: 'fixture.ref' });
    wizard.dbPreset.value = 'mirror';
    wizard.applyDbPreset();
    await wizard.saveSource();
    expect(saveServiceCaDraft.mock.calls[0][0].source.db).toMatchObject({
      certTable: 'ocsp_pub_cert_status',
      archiveCertTable: '',
      delFlagColumn: '',
      caIdColumn: 'root_id',
      username: 'reader',
      passwordRef: 'fixture.ref'
    });
    wizard.dbPreset.value = 'native';
    wizard.applyDbPreset();
    expect(wizard.form.db).toMatchObject({ certTable: 'ca_cert', archiveCertTable: 'ca_archive_cert', delFlagColumn: 'del_flag' });
  });

  it('treats a missing or null response payload as no draft', () => {
    expect(unwrapNullableOcspData({ code: 'OK', data: null })).toBeNull();
    expect(unwrapNullableOcspData({ code: 'OK' })).toBeNull();
    expect(unwrapNullableOcspData({ code: 'OK', data: { caId: largeCaId } })).toEqual({ caId: largeCaId });
  });
  it('saves issuer first, then source and sample, validates and publishes the exact version', async () => {
    const saveServiceCaDraft = vi.fn().mockResolvedValueOnce(draft(1)).mockResolvedValueOnce(draft(2, { responderId }));
    const validateServiceCaDraft = vi.fn().mockResolvedValue(draft(2, { responderId, verifiedVersion: 2 }));
    const publishServiceCaDraft = vi.fn().mockResolvedValue(draft(2, { responderId, verifiedVersion: 2, publishedVersion: 2 }));
    const wizard = setupWizard({ saveServiceCaDraft, validateServiceCaDraft, publishServiceCaDraft });
    wizard.form.caId = largeCaId;
    wizard.form.issuerPem = issuerPem;
    await wizard.saveCertificate();
    expect(wizard.step.value).toBe(1);
    expect(saveServiceCaDraft.mock.calls[0][0]).toEqual({ caId: undefined, expectedVersion: 0, issuerPem });
    expect(wizard.form.caId).toBe(largeCaId);
    wizard.form.sourceCaId = 'external-ca';
    wizard.selectResponder();
    expect(wizard.step.value).toBe(1);
    expect(wizard.failure.value).toBeTruthy();
    wizard.form.responderId = responderId;
    wizard.selectResponder();
    expect(wizard.step.value).toBe(2);
    expect(wizard.failure.value).toBe('');
    expect(saveServiceCaDraft).toHaveBeenCalledOnce();
    Object.assign(wizard.form.db, { url: 'jdbc:mysql://example.invalid/ca', username: 'reader', passwordRef: 'fixture.ref' });
    wizard.form.sampleSerialHex = 'ab';
    await wizard.saveSource();
    expect(wizard.step.value).toBe(3);
    expect(saveServiceCaDraft.mock.calls[1][0]).toMatchObject({
      caId: largeCaId,
      responderId,
      expectedVersion: 1,
      sampleSerialHex: 'AB',
      expectedStatus: 'GOOD'
    });
    expect(saveServiceCaDraft.mock.calls[1][0].source.sourceCaId).toBe('external-ca');
    expect(saveServiceCaDraft.mock.calls[1][0].source.ldap).toBeUndefined();
    await wizard.validate();
    expect(validateServiceCaDraft).toHaveBeenCalledWith(largeCaId, 2);
    expect(wizard.step.value).toBe(4);
    await wizard.publish();
    expect(publishServiceCaDraft).toHaveBeenCalledWith(largeCaId, 2);
    expect(wizard.isPublished.value).toBe(true);
  });

  it('does not publish when verification fails or the returned version differs', async () => {
    const validateServiceCaDraft = vi.fn().mockResolvedValue(draft(2, { verifiedVersion: 1 }));
    const publishServiceCaDraft = vi.fn();
    const wizard = setupWizard({ validateServiceCaDraft, publishServiceCaDraft });
    wizard.form.caId = largeCaId;
    wizard.draft.value = draft(2);
    wizard.step.value = 3;
    await wizard.validate();
    expect(wizard.step.value).toBe(3);
    await wizard.publish();
    expect(publishServiceCaDraft).not.toHaveBeenCalled();
  });

  it('offers unbound responders across pages without exposing other CAs or inactive responders', async () => {
    const pageOcspResponders = vi
      .fn()
      .mockResolvedValueOnce({
        total: 101,
        records: [
          { name: 'foreign', caId: '10', id: '20', status: 'ACTIVE' },
          { name: 'inactive', caId: largeCaId, id: '21', status: 'INACTIVE' },
          { name: 'current', caId: largeCaId, id: '22', status: 'ACTIVE' }
        ]
      })
      .mockResolvedValueOnce({ total: 101, records: [{ name: 'prepared', id: responderId, status: 'UNBOUND', caId: null }] });
    const saveServiceCaDraft = vi.fn().mockResolvedValue(draft(2, { responderId }));
    const wizard = setupWizard({ pageOcspResponders, saveServiceCaDraft });
    wizard.draft.value = draft(1);
    Object.assign(wizard.form, { caId: largeCaId, issuerPem, sourceCaId: 'source-ca', sampleSerialHex: 'ab' });
    await wizard.loadResponders();
    expect(wizard.unboundOptions.value.map(({ name }) => name)).toEqual(['prepared']);
    expect(wizard.responderOptions.value.map(({ name }) => name)).toEqual(['current']);
    wizard.form.responderId = wizard.unboundOptions.value[0].id;
    Object.assign(wizard.form.db, { url: 'jdbc:mysql://example.invalid/ca', username: 'reader', passwordRef: 'fixture.ref' });
    await wizard.saveSource();
    expect(saveServiceCaDraft.mock.calls[0][0]).toMatchObject({ caId: largeCaId, responderId, source: { caId: largeCaId, responderId } });
  });

  it('lists imported materials and sends the material name instead of an existing responder ID', async () => {
    const saveServiceCaDraft = vi.fn().mockResolvedValue(draft(2, { responderId }));
    const listUnassignedOcspSignerMaterials = vi.fn().mockResolvedValue([
      { name: 'waiting', status: 'PENDING' },
      { name: 'prepared', status: 'ACTIVE' }
    ]);
    const pageOcspResponders = vi.fn().mockResolvedValue({
      records: [
        { name: 'other CA', caId: '10', id: '20', status: 'ACTIVE' },
        { name: 'staged', caId: largeCaId, id: responderId, status: 'STAGED' }
      ]
    });
    const wizard = setupWizard({ saveServiceCaDraft, listUnassignedOcspSignerMaterials, pageOcspResponders });
    wizard.draft.value = draft(1);
    Object.assign(wizard.form, {
      caId: largeCaId,
      issuerPem,
      sourceCaId: 'source-ca',
      sampleSerialHex: 'ab',
      responderId: 'material:prepared'
    });
    Object.assign(wizard.form.db, { url: 'jdbc:mysql://example.invalid/ca', username: 'reader', passwordRef: 'fixture.ref' });
    await wizard.loadSigningMaterials();
    await wizard.loadResponders();
    expect(wizard.materialOptions.value.map(({ name }) => name)).toEqual(['prepared']);
    expect(wizard.responderOptions.value.map(({ name }) => name)).toEqual(['staged']);
    await wizard.saveSource();
    const request = saveServiceCaDraft.mock.calls[0][0];
    expect(request).toMatchObject({ signerMaterialName: 'prepared', expectedVersion: 1, issuerPem, caId: largeCaId });
    expect(request.responderId).toBeUndefined();
    expect(request.source.responderId).toBeUndefined();
    expect(wizard.form.responderId).toBe(responderId);
    expect(wizard.step.value).toBe(3);
  });

  it('requires the external source CA identifier before saving a data source', async () => {
    const saveServiceCaDraft = vi.fn();
    const wizard = setupWizard({ saveServiceCaDraft });
    wizard.form.caId = largeCaId;
    wizard.draft.value = draft(1);
    wizard.form.responderId = responderId;
    wizard.form.sourceCaId = '  ';
    await wizard.saveSource();
    expect(saveServiceCaDraft).not.toHaveBeenCalled();
  });

  it('loads a stored draft without recovering connection credentials', async () => {
    const getServiceCaDraft = vi.fn().mockResolvedValue(draft(2, { responderId, verifiedVersion: '2', sourceType: 'DB' }));
    const wizard = setupWizard({ getServiceCaDraft });
    wizard.form.caId = largeCaId;
    await wizard.loadDraft();
    expect(wizard.step.value).toBe(4);
    expect(wizard.form.responderId).toBe(responderId);
    expect(wizard.form.sourceCaId).toBe(largeCaId);
    expect(wizard.form.db.passwordRef).toBe('');
    expect(wizard.form.db.url).toBe('');
  });

  it('accepts serialized version strings without changing the exact CA ID', async () => {
    const validateServiceCaDraft = vi.fn().mockResolvedValue(draft(2, { verifiedVersion: '2' }));
    const publishServiceCaDraft = vi.fn().mockResolvedValue(draft(2, { verifiedVersion: '2', publishedVersion: '2' }));
    const wizard = setupWizard({ validateServiceCaDraft, publishServiceCaDraft });
    wizard.form.caId = largeCaId;
    wizard.draft.value = { ...draft(2), version: '2' };
    wizard.step.value = 3;
    await wizard.validate();
    await wizard.publish();
    expect(publishServiceCaDraft).toHaveBeenCalledWith(largeCaId, 2);
    expect(wizard.isPublished.value).toBe(true);
  });
});

it('starts a new association at responder selection even if the previous version is already live', async () => {
  const saveServiceCaDraft = vi.fn();
  const wizard = setupWizard(
    { getServiceCaDraft: vi.fn().mockResolvedValue(draft(4, { publishedVersion: 4, responderId: '4' })), saveServiceCaDraft },
    responderId
  );
  wizard.form.caId = largeCaId;
  await wizard.loadDraft();
  expect(wizard.step.value).toBe(1);
  expect(wizard.form.responderId).toBe(responderId);
  expect(wizard.draft.value.responderId).toBe('4');
  wizard.selectResponder();
  expect(wizard.step.value).toBe(2);
  expect(saveServiceCaDraft).not.toHaveBeenCalled();
});
