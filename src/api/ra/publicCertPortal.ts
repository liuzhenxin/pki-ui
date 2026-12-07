import { publicCertFormData } from '@/utils/publicCertForm';
import axios from 'axios';
import type { PublicCert, PublicCertAttachment, PublicCertDetail, PublicCertEmployee, PublicCertQuery, PublicCertType, SelfAccess } from '@/api/ra/publicCert';

const portalClient = axios.create({
  // Employee portal calls bypass the gateway's RA-token filter. Nginx forwards
  // this same-origin path only to the RA portal endpoints.
  baseURL: '/ra-public-cert-api',
  timeout: 50000,
  headers: {
    clientid: import.meta.env.VITE_APP_CLIENT_ID
  }
});

const portalHeaders = (token?: string) =>
  token
    ? {
        'X-FAW-VW-Portal-Token': token
      }
    : undefined;

const portalMultipartHeaders = (token: string) => ({
  ...portalHeaders(token),
  'Content-Type': 'multipart/form-data'
});

function unwrap<T>(response: any): T {
  const body = response?.data ?? response;
  const code = body?.code === 'OK' || body?.code === undefined ? 200 : Number(body.code);
  if (code !== 200) {
    throw new Error(body?.msg || '请求失败');
  }
  return (body?.data ?? body) as T;
}

async function portalRequest<T>(request: Promise<any>): Promise<T> {
  let response: any;
  try {
    response = await request;
    return unwrap<T>(response);
  } catch (error: any) {
    const body = error?.response?.data;
    const message = body?.msg || body?.message || error?.message || '请求失败';
    if (typeof window !== 'undefined' && (/登录已失效|录入权限已被取消/.test(message) || error?.response?.status === 401)) {
      const headers = (response?.config || error?.config)?.headers;
      const token = headers?.get?.('X-FAW-VW-Portal-Token') || headers?.['X-FAW-VW-Portal-Token'];
      window.dispatchEvent(new CustomEvent('fawvw-portal-expired', { detail: { token } }));
    }
    throw new Error(message);
  }
}

const cleanQuery = (query: PublicCertQuery) => ({
  ...query,
  domainName: query.domainName || undefined,
  serialNumber: query.serialNumber || undefined,
  certTypeName: query.certTypeName || undefined,
  systemName: query.systemName || undefined,
  ownerKeyword: query.ownerKeyword || undefined,
  approvalStatus: query.approvalStatus || undefined,
  certStatus: query.certStatus || undefined,
  ownerChangeRequired: query.ownerChangeRequired === null ? undefined : query.ownerChangeRequired,
  notAfterStart: query.notAfterStart || undefined,
  notAfterEnd: query.notAfterEnd || undefined,
  pageNum: Number(query.pageNum || 1),
  pageSize: Number(query.pageSize || 10)
});

export interface PortalLoginResult {
  token: string;
  access: SelfAccess;
}

export interface PortalIamStartResult {
  iamEnabled: boolean;
  authorizeUrl?: string;
  loginResult?: PortalLoginResult;
}

export const loginPublicCertPortal = async (domainAccount: string): Promise<PortalLoginResult> =>
  portalRequest(portalClient.post('/v1/public-certs/portal/login', { domainAccount }));

export const startPublicCertPortalIam = async (domainAccount: string, redirectUri: string): Promise<PortalIamStartResult> =>
  portalRequest(portalClient.post('/v1/public-certs/portal/iam/start', { domainAccount, redirectUri }));

export const completePublicCertPortalIam = async (code: string, state: string): Promise<PortalLoginResult> =>
  portalRequest(portalClient.post('/v1/public-certs/portal/iam/callback', { code, state }));

export const logoutPublicCertPortal = async (token: string) =>
  portalRequest<void>(portalClient.post('/v1/public-certs/portal/logout', null, { headers: portalHeaders(token) }));

export const getPublicCertPortalAccess = async (token: string): Promise<SelfAccess> =>
  portalRequest(portalClient.get('/v1/public-certs/portal/access', { headers: portalHeaders(token) }));

export const pagePublicCertPortal = async (token: string, query: PublicCertQuery): Promise<any> =>
  portalRequest(portalClient.post('/v1/public-certs/portal/page', cleanQuery(query), { headers: portalHeaders(token) }));

export const listPublicCertPortalTypes = async (token: string): Promise<PublicCertType[]> =>
  portalRequest(portalClient.get('/v1/public-certs/portal/types', { headers: portalHeaders(token) }));

export const searchPublicCertPortalEmployees = async (token: string, keyword: string): Promise<PublicCertEmployee[]> =>
  portalRequest(portalClient.get('/v1/public-certs/portal/employees', { headers: portalHeaders(token), params: { keyword } }));

export const getPublicCertPortal = async (token: string, id: number | string): Promise<PublicCertDetail> =>
  portalRequest(portalClient.get(`/v1/public-certs/portal/${id}`, { headers: portalHeaders(token) }));

export const saveAndSubmitPublicCertPortal = async (token: string, data: PublicCert, files: File[]): Promise<PublicCertDetail> =>
  portalRequest(portalClient.post('/v1/public-certs/portal', publicCertFormData(data, files), {
    headers: portalMultipartHeaders(token),
    timeout: 120_000
  }));

export const submitPublicCertPortal = async (token: string, id: number | string): Promise<PublicCert> =>
  portalRequest(portalClient.post(`/v1/public-certs/portal/${id}/submit`, null, { headers: portalHeaders(token) }));

export const uploadPublicCertPortalAttachment = async (token: string, id: number | string, file: File): Promise<PublicCertAttachment> => {
  const form = new FormData();
  form.append('file', file);
  return portalRequest(portalClient.post(`/v1/public-certs/portal/${id}/attachments`, form, {
    headers: portalMultipartHeaders(token),
    timeout: 120_000
  }));
};

export async function downloadPublicCertPortalAttachment(token: string, id: number | string, attachmentId: number | string) {
  const response = await portalClient.get(`/v1/public-certs/portal/${id}/attachments/${attachmentId}`, {
    headers: portalHeaders(token), responseType: 'blob'
  });
  return response.data as Blob;
}
