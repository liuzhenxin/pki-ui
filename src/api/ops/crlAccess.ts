import request from '@/utils/request';
import { opsApiBaseURL as baseURL } from '@/api/ops';

export interface Source {
  ip: string;
  application?: string;
  shared?: number;
  expectedHours?: number;
  path: string;
  issuer?: string;
  requests: number;
  downloads: number;
  failures: number;
  firstSeen: number;
  lastSeen: number;
  lastSuccess?: number;
}
export interface Entry extends Source {
  requestId: string;
  time: number;
  node: string;
  host: string;
  method: string;
  status: number;
  outcome: string;
  agent: string;
  bytes: number;
  elapsed: number;
}
export interface Finding {
  ip: string;
  path: string;
  application?: string;
  reason: string;
}
export interface Query {
  days: number;
  page: number;
  ip: string;
  ca: string;
  state: string;
}
export interface Report {
  summary: {
    apps: number;
    requests: number;
    downloads: number;
    ips: number;
    failures: number;
    unknowns: number;
    lastSeen?: number;
    editable: boolean;
  };
  sources: Source[];
  details: Entry[];
  trend: { bucket: number; requests: number; downloads: number; failures: number }[];
  applications: string[];
  issuers: string[];
  page: number;
  pageSize: number;
}

const url = '/v1/monitors/crl';

export function getCrlReport(params: Query) {
  return request<unknown, Report>({ baseURL, url, method: 'get', params });
}
export function getCrlFindings() {
  return request<unknown, Finding[]>({ baseURL, url: url + '/alerts', method: 'get' });
}
export function saveCrlAssociation(target: 'source' | 'distribution', data: object) {
  return request({ baseURL, url: url + '/' + target, method: 'put', data });
}
export function applicationOf(row: Pick<Source, 'shared' | 'application'>) {
  return Number(row.shared) ? '共享出口' + (row.application ? ' · ' + row.application : '') : row.application || '待识别';
}
export function issuerOf(row: Pick<Source, 'path' | 'issuer'>) {
  return row.issuer || (row.path.indexOf('/', 1) > 0 ? row.path.split('/')[1] : row.path);
}
export const outcomes: Record<string, string> = {
  DOWNLOAD: '完整下载',
  PROBE: '探测',
  FAILED: '失败',
  PARTIAL: '部分传输',
  CACHED: '缓存命中'
};
