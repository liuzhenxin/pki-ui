<template>
  <div class="p-3">
    <el-card shadow="never">
      <template #header>{{ title }}</template>
      <el-form inline @submit.prevent="search">
        <el-form-item label="时间">
          <el-date-picker v-model="timeRange" type="datetimerange" start-placeholder="开始时间" end-placeholder="结束时间" />
        </el-form-item>
        <el-form-item label="结果">
          <el-select v-model="status" clearable placeholder="全部结果" style="width: 120px">
            <el-option label="成功" :value="0" />
            <el-option label="失败" :value="1" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" native-type="submit" :loading="loading">查询</el-button>
        </el-form-item>
      </el-form>
      <el-alert v-if="listError" title="日志加载失败，请重试" type="error" :closable="false" show-icon />
      <el-table v-loading="loading" :data="records" row-key="id" empty-text="暂无日志">
        <el-table-column
          v-for="column in columns"
          :key="column.field"
          :prop="column.field"
          :label="column.label"
          :formatter="column.formatter"
          min-width="130"
          show-overflow-tooltip
        />
        <el-table-column label="时间" min-width="175">
          <template #default="{ row }">{{ parseTime(row.createTime) || '—' }}</template>
        </el-table-column>
        <el-table-column label="结果" width="90">
          <template #default="{ row }">
            <el-tag :type="row.status === 0 ? 'success' : 'danger'">{{ statusText(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="详情" width="88">
          <template #default="{ row }">
            <el-button link type="primary" :disabled="detailLoading" @click="openDetail(row.id)">查看</el-button>
          </template>
        </el-table-column>
      </el-table>
      <pagination v-show="total > 0" v-model:page="pageNum" v-model:limit="pageSize" :total="total" @pagination="load" />
    </el-card>
    <el-dialog v-model="detailVisible" :title="`${title}详情`" width="min(600px, 92vw)">
      <el-alert v-if="detailError" title="日志详情加载失败，请关闭后重试" type="error" :closable="false" show-icon />
      <el-descriptions v-else v-loading="detailLoading" :column="1" border>
        <template v-if="detail">
          <el-descriptions-item label="编号">{{ detail.id }}</el-descriptions-item>
          <el-descriptions-item label="时间">{{ parseTime(detail.createTime) || '—' }}</el-descriptions-item>
          <el-descriptions-item label="结果">{{ statusText(detail.status) }}</el-descriptions-item>
          <el-descriptions-item v-for="column in detailColumns" :key="column.field" :label="column.label">
            {{ column.formatter?.(detail) ?? detail[column.field] ?? '—' }}
          </el-descriptions-item>
        </template>
      </el-descriptions>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { certificateSignatureGrantType } from '@/api/auth/grantTypes';
import { getOpsAuditLog, pageOpsAuditLogs, type OpsAuditLog, type OpsAuditLogKind } from '@/api/ops/auditLogs';
import { parseTime } from '@/utils/ruoyi';

const props = defineProps<{ kind: OpsAuditLogKind }>();
const isLogin = computed(() => props.kind === 'login');
const title = computed(() => (isLogin.value ? '登录日志' : '操作日志'));
type Column = { field: keyof OpsAuditLog; label: string; formatter?: (row: OpsAuditLog) => string };

const loginMethods = new Map([
  ['username_password', '账号密码登录'],
  ['authorization_code', '授权码登录'],
  ['mobile', '手机号登录'],
  ['mail', '邮箱登录'],
  [certificateSignatureGrantType, '证书签名登录'],
  ['certificate_signature', '证书签名登录'],
  ['test', '测试登录']
]);

function loginMethodText(row: OpsAuditLog) {
  const type = row.type?.trim().toLowerCase();
  return type ? (loginMethods.get(type) ?? '未知登录方式') : '—';
}

const columns = computed<Column[]>(() =>
  isLogin.value
    ? [
        { field: 'username', label: '登录账号' },
        { field: 'type', label: '登录方式', formatter: loginMethodText },
        { field: 'ipAddress', label: '来源 IP' }
      ]
    : [
        { field: 'operator', label: '操作人' },
        { field: 'moduleName', label: '模块' },
        { field: 'name', label: '操作' },
        { field: 'ipAddress', label: '来源 IP' }
      ]
);
const detailColumns = computed<Column[]>(() => [
  ...columns.value,
  ...(isLogin.value
    ? ([
        { field: 'browser', label: '浏览器' },
        { field: 'os', label: '操作系统' }
      ] as const)
    : ([{ field: 'costTime', label: '耗时（毫秒）' }] as const))
]);

const timeRange = ref<[Date, Date] | null>(null);
const status = ref<number>();
const pageNum = ref(1);
const pageSize = ref(20);
const records = ref<OpsAuditLog[]>([]);
const total = ref(0);
const loading = ref(false);
const listError = ref(false);
const detail = ref<OpsAuditLog>();
const detailVisible = ref(false);
const detailLoading = ref(false);
const detailError = ref(false);
let listRequest = 0;

const statusText = (value: number) => (value === 0 ? '成功' : '失败');

const load = async () => {
  const request = ++listRequest;
  loading.value = true;
  listError.value = false;
  try {
    const response = await pageOpsAuditLogs(props.kind, {
      pageNum: pageNum.value,
      pageSize: pageSize.value,
      status: typeof status.value === 'number' ? status.value : undefined,
      startTime: timeRange.value?.[0].toISOString(),
      endTime: timeRange.value?.[1].toISOString()
    });
    if (request === listRequest) {
      records.value = response.data?.records ?? [];
      total.value = response.data?.total ?? 0;
    }
  } catch {
    if (request === listRequest) {
      records.value = [];
      total.value = 0;
      listError.value = true;
    }
  } finally {
    if (request === listRequest) loading.value = false;
  }
};

const search = () => {
  pageNum.value = 1;
  return load();
};

const openDetail = async (id: string) => {
  detail.value = undefined;
  detailVisible.value = true;
  detailLoading.value = true;
  detailError.value = false;
  try {
    const response = await getOpsAuditLog(props.kind, id);
    detail.value = response.data;
  } catch {
    detailError.value = true;
  } finally {
    detailLoading.value = false;
  }
};

onMounted(load);
</script>
