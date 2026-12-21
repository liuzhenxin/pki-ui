import request from '@/utils/request';
import { Result } from '@/api/types';

export function pagePublisher(query: any): Promise<Result<any>> {
  return request({
    url: '/ca/v1/publishers/page',
    method: 'post',
    data: query
  }) as any;
}

export function getPublisher(id: string | number): Promise<Result<any>> {
  return request({
    url: `/ca/v1/publishers/${id}`,
    method: 'get'
  }) as any;
}

export function savePublisher(data: any): Promise<Result<any>> {
  return request({
    url: '/ca/v1/publishers',
    method: 'post',
    data
  }) as any;
}

export function modifyPublisher(data: any): Promise<Result<any>> {
  return request({
    url: '/ca/v1/publishers',
    method: 'put',
    data
  }) as any;
}

export function removePublisher(ids: (string | number)[]): Promise<Result<any>> {
  return request({
    url: '/ca/v1/publishers',
    method: 'delete',
    data: ids
  }) as any;
}

export function importPublisher(formData: FormData): Promise<Result<any>> {
  return request({
    url: '/ca/v1/publishers/import',
    method: 'post',
    data: formData,
    headers: {
      'Content-Type': 'multipart/form-data'
    }
  }) as any;
}

export function exportPublisher(query: any): Promise<any> {
  return request({
    url: '/ca/v1/publishers/export',
    method: 'post',
    data: query,
    responseType: 'blob'
  }) as any;
}

/** 手动发布证书 */
export function publishCert(data: { certId: number; publisherId?: number; rootId?: number }): Promise<Result<any>> {
  return request({
    url: '/ca/v1/publishers/publish',
    method: 'post',
    data
  }) as any;
}

/** 重试发布队列项 */
export function retryPublish(ids: (string | number)[]): Promise<Result<any>> {
  return request({
    url: '/ca/v1/publishers/publish-queue/retry',
    method: 'post',
    data: { ids }
  }) as any;
}

/** 分页查询发布队列 */
export function pagePublishQueue(query: any): Promise<Result<any>> {
  return request({
    url: '/ca/v1/publishers/publish-queue/page',
    method: 'post',
    data: query
  }) as any;
}

/** 查询证书发布状态 */
export function getPublishQueueStatus(certId: string | number): Promise<Result<any>> {
  return request({
    url: `/ca/v1/publishers/publish-queue/${certId}/status`,
    method: 'get'
  }) as any;
}

/** 测试发布者连接 */
export function testPublisherConnection(id: string | number): Promise<Result<any>> {
  return request({
    url: `/ca/v1/publishers/${id}/test`,
    method: 'post'
  }) as any;
}

/** 测试未保存的发布者配置（新增/修改对话框用） */
export function testPublisherConfig(data: { co: { type?: string; conf?: string } }): Promise<Result<any>> {
  return request({
    url: '/ca/v1/publishers/test',
    method: 'post',
    data
  }) as any;
}

export interface HistoryProgress {
  rootId: string;
  status: 'RUNNING' | 'CANCELLED' | 'COMPLETED';
  enqueuedCount: number;
}

export function startHistorySync(data: {
  publisherId: string | number;
  rootId?: string | number;
  fromMillis?: number;
  toMillis?: number;
  onlyMissing: boolean;
}) {
  return request({ url: '/ca/v1/publishers/sync-history', method: 'post', data });
}

export function getHistoryProgress(id: string | number): Promise<Result<HistoryProgress[]>> {
  return request({ url: `/ca/v1/publishers/${id}/sync-history`, method: 'get' }) as any;
}

export function cancelHistorySync(id: string | number) {
  return request({ url: `/ca/v1/publishers/${id}/sync-history/cancel`, method: 'post' });
}

export interface PublisherImpact {
  id: string;
  name: string;
  type: string;
  enabled: boolean;
  tableName?: string;
  roots: number;
  pending: number;
  processing: number;
  history: number;
  expiry: number;
}

export function previewPublisherImpact(ids: (string | number)[]): Promise<Result<PublisherImpact[]>> {
  return request({ url: '/ca/v1/publishers/impact', method: 'post', data: ids }) as any;
}

export function changePublisherStatus(ids: (string | number)[], enabled: boolean) {
  return request({ url: `/ca/v1/publishers/${enabled ? 'enable' : 'disable'}`, method: 'post', data: ids });
}

export interface CrlReplica {
  node: string;
  databaseNumber: string | null;
  localNumber: string | null;
  status: 'SYNCED' | 'FAILED' | 'WAITING' | 'STALE';
  message: string;
  checkedAt: number;
}

export function getCrlReplicas(id: string | number): Promise<Result<CrlReplica[]>> {
  return request({ url: `/ca/v1/publishers/${id}/crl-sync`, method: 'get' }) as any;
}

export function syncCrlReplicas(id: string | number): Promise<Result<number>> {
  return request({ url: `/ca/v1/publishers/${id}/crl-sync`, method: 'post' }) as any;
}
