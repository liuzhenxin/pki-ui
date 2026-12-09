import request from '@/utils/request';
import type { Result } from '@/api/types';

export type OpsAuditLogKind = 'login' | 'operate';

export interface OpsAuditLog {
  id: string;
  createTime: string;
  ipAddress: string;
  status: number;
  username?: string;
  type?: string;
  browser?: string;
  os?: string;
  operator?: string;
  moduleName?: string;
  name?: string;
  costTime?: number;
}

interface OpsAuditLogQuery {
  pageNum: number;
  pageSize: number;
  status?: number;
  startTime?: string;
  endTime?: string;
}

const base = '/admin/v1/ops-audit-logs';

export function pageOpsAuditLogs(kind: OpsAuditLogKind, params: OpsAuditLogQuery) {
  return request<unknown, Result<{ records: OpsAuditLog[]; total: number }>>({ url: `${base}/${kind}`, method: 'get', params });
}

export function getOpsAuditLog(kind: OpsAuditLogKind, id: string) {
  return request<unknown, Result<OpsAuditLog>>({ url: `${base}/${kind}/${encodeURIComponent(id)}`, method: 'get' });
}
