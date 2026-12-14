import request from '@/utils/request';
import { Result } from '@/api/types';

export type RaCertStatus = 'VALID' | 'EXPIRED' | 'NOT_YET_VALID' | 'REVOKED' | 'HOLD';

export interface RaCertQuery {
  pageNum: number;
  pageSize: number;
  serialNumber?: string;
  subject?: string;
  userInfo?: string;
  status?: RaCertStatus | '';
  profileName?: string;
  issuer?: string;
  profileId?: string;
  rootId?: string;
  validFrom?: string;
  validTo?: string;
}

export interface RaCertSummary {
  id: string | number;
  serialNumber: string;
  subject: string;
  userId?: string | number | null;
  userName?: string;
  domainAccount?: string;
  deptId?: string | number;
  deptName?: string;
  rootId?: string | number | null;
  rootName?: string;
  profileId?: string | number | null;
  profileName?: string;
  notBefore?: string;
  notAfter?: string;
  createTime?: string;
  status: RaCertStatus;
  statusName: string;
  keySource?: string;
  pkcs12Available?: boolean;
  employeeP12Available?: boolean;
  keyRecoveryAvailable?: boolean;
}

export interface RaCertDetail {
  summary: RaCertSummary;
  requestSubject?: string;
  cert: string;
  sha1?: string;
  revoked: boolean;
  revocationReason?: number;
  revocationTime?: string;
  x509?: {
    version: number;
    issuerDn: string;
    subjectDn: string;
    signatureAlgorithm: string;
    publicKeyAlgorithm: string;
    sha256: string;
    keyUsages: string[];
    extendedKeyUsages: string[];
    subjectAlternativeNames: string[];
  };
  parseWarning?: string;
}

export interface RaCertFilterOption {
  id: string;
  name: string;
}

export function getRaCertFilterOptions(): Promise<Result<{ profiles: RaCertFilterOption[]; issuers: RaCertFilterOption[] }>> {
  return request({ url: '/ra/v1/certs/filter-options', method: 'get' }) as any;
}

export function pageRaCert(query: RaCertQuery): Promise<Result<any>> {
  return request({
    url: '/ra/v1/certs/page',
    method: 'post',
    data: query
  }) as any;
}

export function getRaCert(id: string | number): Promise<Result<RaCertDetail>> {
  return request({
    url: `/ra/v1/certs/${id}`,
    method: 'get'
  }) as any;
}

export type RaCertOperation = 'renewal' | 'update' | 'revoke' | 'reissue' | 'freeze' | 'unfreeze';

export function getRaOperationCertDetail(id: string | number, operation: RaCertOperation): Promise<Result<RaCertDetail>> {
  return request({ url: `/ra/v1/certs/${id}/operation-detail/${operation}`, method: 'get' }) as any;
}

export function downloadRaCert(id: string | number, format: 'pem' | 'cer' | 'der' | 'p7b'): Promise<Blob> {
  return request({
    url: `/ra/v1/certs/${id}/download/${format}`,
    method: 'get',
    responseType: 'blob'
  }) as any;
}

export interface PfxExportFields {
  privateKey: string;
  keyPassword: string;
  password: string;
}

export function requestRaPfx(url: string, form: PfxExportFields, verifyOnly: boolean) {
  return request({
    url,
    method: 'post',
    data: { privateKey: form.privateKey, keyPassword: form.keyPassword, password: verifyOnly ? undefined : form.password, verifyOnly },
    headers: { repeatSubmit: false, sensitive: true, hideErrorNotify: true },
    responseType: verifyOnly ? 'json' : 'blob'
  });
}

export function packageRaCertPfx(id: string | number, form: PfxExportFields, verifyOnly: boolean) {
  return requestRaPfx(`/ra/v1/certs/${id}/pfx`, form, verifyOnly);
}

export function downloadRaManagedPfx(id: string | number, password: string): Promise<Blob> {
  return request({
    url: `/ra/v1/certs/${id}/pfx-managed`,
    method: 'post',
    data: { password },
    headers: { repeatSubmit: false, sensitive: true, hideErrorNotify: true },
    responseType: 'blob'
  }) as any;
}

export function downloadRaPkcs12(id: string | number, password: string): Promise<Blob> {
  return request({
    url: `/ra/v1/certs/${id}/pkcs12`,
    method: 'post',
    data: { password },
    responseType: 'blob'
  }) as any;
}

export interface RaKmcKeyStatus {
  keyId?: string;
  algorithm?: string;
  keySize?: number;
  status: number;
  statusText?: string;
}

export interface RaCertRecoverPayload {
  wrappingCsrBase64?: string;
  issueType?: 'usb_key' | 'file';
  filePassword?: string;
  fileFormat?: string;
}

export function queryRaKmcKeyStatus(id: string | number): Promise<Result<RaKmcKeyStatus>> {
  return request({
    url: `/ra/v1/certs/${id}/kmc-key-status`,
    method: 'get'
  }) as any;
}

export function recoverRaKey(id: string | number, data: RaCertRecoverPayload): Promise<Result<any>> {
  return request({
    url: `/ra/v1/certs/${id}/recover-key`,
    method: 'post',
    data
  }) as any;
}

export function downloadRaKmcP12(id: string | number, password: string) {
  return request<unknown, Result<{ fileBase64?: string; fileName?: string }>>({
    url: `/ra/v1/certs/${id}/kmc-p12`,
    method: 'post',
    data: { password }
  });
}
