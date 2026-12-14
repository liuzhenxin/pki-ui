import request from '@/utils/request';
import { Result } from '@/api/types';

export type RaCaStatus = 'ACTIVE' | 'SUSPENDED' | 'RETIRED';

export interface RaCaInstance {
  id?: number | string;
  code: string;
  name: string;
  baseUrl: string;
  mode: 'external' | 'gateway' | 'direct';
  status: RaCaStatus;
  defaultForApply: number;
  requestorName?: string;
  connectTimeoutMs: number;
  readTimeoutMs: number;
  healthStatus?: string;
  lastHealthTime?: string;
  lastHealthMessage?: string;
  lastSyncTime?: string;
  createTime?: string;
  updateTime?: string;
}

export interface RaCaInstanceQuery {
  pageNum: number;
  pageSize: number;
  keyword?: string;
  status?: RaCaStatus | '';
  mode?: string;
}

export interface RaCaConnectionCheck {
  name: string;
  passed: boolean;
  message?: string;
}

export interface RaCaConnectionTest {
  passed: boolean;
  checkedAt: string;
  checks: RaCaConnectionCheck[];
}

export interface RaCaSyncResult {
  caInstanceId: number | string;
  caCode: string;
  rootCount: number;
  profileCount: number;
  relationCount: number;
}

function withPage(query: RaCaInstanceQuery) {
  const pageNum = Number(query.pageNum || 1);
  const pageSize = Number(query.pageSize || 10);
  return {
    ...query,
    status: query.status || undefined,
    mode: query.mode || undefined,
    keyword: query.keyword?.trim() || undefined,
    pageNum,
    pageSize,
    pageIndex: (pageNum - 1) * pageSize
  };
}

export function pageRaCaInstance(query: RaCaInstanceQuery): Promise<Result<any>> {
  return request({ url: '/ra/v1/ca-instances/page', method: 'post', data: withPage(query) }) as any;
}

export function getRaCaInstance(id: number | string): Promise<Result<RaCaInstance>> {
  return request({ url: `/ra/v1/ca-instances/${id}`, method: 'get' }) as any;
}

type RaCaInstanceConfiguration = Pick<
  RaCaInstance,
  'id' | 'code' | 'name' | 'baseUrl' | 'mode' | 'requestorName' | 'connectTimeoutMs' | 'readTimeoutMs'
>;

export function saveRaCaInstance(data: RaCaInstanceConfiguration): Promise<Result<number | string>> {
  return request({ url: '/ra/v1/ca-instances', method: 'post', data }) as any;
}

export function modifyRaCaInstance(data: RaCaInstanceConfiguration): Promise<Result<void>> {
  return request({ url: '/ra/v1/ca-instances', method: 'put', data }) as any;
}

export function removeRaCaInstance(id: number | string): Promise<Result<void>> {
  return request({ url: `/ra/v1/ca-instances/${id}`, method: 'delete' }) as any;
}

export function updateRaCaInstanceStatus(id: number | string, status: RaCaStatus): Promise<Result<void>> {
  return request({ url: `/ra/v1/ca-instances/${id}/status`, method: 'put', data: { status } }) as any;
}

export function setDefaultRaCaInstance(id: number | string): Promise<Result<void>> {
  return request({ url: `/ra/v1/ca-instances/${id}/default`, method: 'put' }) as any;
}

export function testRaCaConnection(id: number | string): Promise<Result<RaCaConnectionTest>> {
  return request({ url: `/ra/v1/ca-instances/${id}/test`, method: 'post' }) as any;
}

export function syncRaCaInstance(id: number | string): Promise<Result<RaCaSyncResult>> {
  return request({ url: `/ra/v1/ca-instances/${id}/sync`, method: 'post' }) as any;
}

export interface RaCaSyncSettings {
  enabled: boolean;
  interval: number;
  unit: 'MINUTES' | 'HOURS';
}

export function getRaCaSyncSettings(): Promise<Result<RaCaSyncSettings>> {
  return request({ url: '/ra/v1/ca-instances/sync-settings', method: 'get' }) as any;
}

export function saveRaCaSyncSettings(data: RaCaSyncSettings): Promise<Result<RaCaSyncSettings>> {
  return request({ url: '/ra/v1/ca-instances/sync-settings', method: 'put', data }) as any;
}
