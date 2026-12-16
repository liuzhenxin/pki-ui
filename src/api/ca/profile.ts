import request from '@/utils/request';
import { DualCertProfileCO, ProfileCO } from './types';
import { Result } from '@/api/types';

// 查询证书模板列表
export function listProfile(data?: { type?: string }): Promise<Result<ProfileCO[]>> {
  return request({
    url: '/ca/v1/profiles/list',
    method: 'post',
    data: data || {}
  }) as any;
}

// 分页查询证书模板列表
export function pageProfile(query: any): Promise<Result<any>> {
  const pageNum = Number(query?.pageNum || 1);
  const pageSize = Number(query?.pageSize || 10);
  return request({
    url: '/ca/v1/profiles/page',
    method: 'post',
    data: {
      ...query,
      pageNum,
      pageSize,
      pageIndex: (pageNum - 1) * pageSize
    }
  }) as any;
}

// 查询证书模板详情
export function getProfile(id: string | number): Promise<Result<ProfileCO>> {
  return request({
    url: `/ca/v1/profiles/${id}`,
    method: 'get'
  }) as any;
}

// 根据名称获取证书模板详情
export function getProfileByName(name: string): Promise<Result<ProfileCO>> {
  return request({
    url: `/ca/v1/profiles/name/${name}`,
    method: 'get'
  }) as any;
}

// 保存证书模板
export function saveProfile(data: any): Promise<Result<any>> {
  return request({
    url: '/ca/v1/profiles',
    method: 'post',
    data: data
  }) as any;
}

// 修改证书模板
export function modifyProfile(data: any): Promise<Result<any>> {
  return request({
    url: '/ca/v1/profiles',
    method: 'put',
    data: data
  }) as any;
}

// 删除证书模板
export function removeProfile(ids: (string | number)[]): Promise<Result<any>> {
  return request({
    url: '/ca/v1/profiles',
    method: 'delete',
    data: ids
  }) as any;
}

// 导入证书模板
export function importProfile(formData: FormData): Promise<Result<any>> {
  return request({
    url: '/ca/v1/profiles/import',
    method: 'post',
    data: formData,
    headers: {
      'Content-Type': 'multipart/form-data'
    }
  }) as any;
}

// 导出证书模板
export function exportProfile(ids: (string | number)[]): Promise<Blob> {
  return request({
    url: '/ca/v1/profiles/export',
    method: 'post',
    params: { format: 'json' },
    data: ids,
    responseType: 'blob'
  }) as unknown as Promise<Blob>;
}

// 证书模板初始化接口
export function initProfiles(data: { ids: string[] }): Promise<Result<any>> {
  return request({
    url: '/ca/v1/profiles/init',
    method: 'post',
    data: data
  }) as any;
}

// 查询初始化证书模板列表
export function listInitProfile(): Promise<Result<ProfileCO[]>> {
  return request({
    url: '/ca/v1/profiles/init-list',
    method: 'post',
    data: {}
  }) as any;
}

// 查询双证书模板对列表
export function listDualCertProfiles(): Promise<Result<DualCertProfileCO[]>> {
  return request({
    url: '/ca/v1/profiles/dual-pairs',
    method: 'post',
    data: {}
  }) as any;
}
