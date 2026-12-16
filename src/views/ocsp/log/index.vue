<template>
  <div class="app-container ocsp-page">
    <OcspPageHeader title="请求日志" description="按证书、响应者与时间筛选请求，查看协议处理结果。" />

    <el-card shadow="never" class="mb16">
      <el-form :inline="true" :model="query">
        <el-form-item label="时间">
          <el-date-picker
            v-model="timeRange"
            type="datetimerange"
            :shortcuts="shortcuts"
            start-placeholder="开始"
            end-placeholder="结束"
            value-format="YYYY-MM-DD HH:mm:ss"
          />
        </el-form-item>
        <el-form-item label="序列号">
          <el-input v-model="query.certSerialNumber" clearable />
        </el-form-item>
        <el-form-item label="证书状态">
          <el-select v-model="query.certStatus" clearable style="width: 140px">
            <el-option label="GOOD" value="GOOD" />
            <el-option label="REVOKED" value="REVOKED" />
            <el-option label="UNKNOWN" value="UNKNOWN" />
          </el-select>
        </el-form-item>
        <el-form-item label="响应状态">
          <el-select v-model="query.responseStatus" clearable filterable allow-create placeholder="全部" style="width: 205px">
            <el-option v-for="status in responseCodes" :key="status" :label="status" :value="status" />
          </el-select>
        </el-form-item>
        <el-form-item label="CA ID">
          <el-input v-model="query.caId" inputmode="numeric" placeholder="完整 CA ID，可留空" clearable />
        </el-form-item>
        <el-form-item label="响应者">
          <el-input v-model="query.responderId" inputmode="numeric" placeholder="完整响应者 ID，可留空" clearable />
        </el-form-item>
        <el-form-item label="客户端 IP">
          <el-input v-model="query.clientIp" clearable />
        </el-form-item>
        <el-form-item label="Nonce">
          <el-select v-model="query.hasNonce" clearable style="width: 120px">
            <el-option label="有" :value="true" />
            <el-option label="无" :value="false" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" icon="Search" @click="handleQuery">搜索</el-button>
          <el-button icon="Refresh" @click="resetQuery">重置</el-button>
          <el-button v-hasPermi="['ocsp:log:export']" type="success" plain icon="Download" @click="handleExport">导出 CSV</el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card shadow="never">
      <el-table v-loading="loading" :data="rows" border>
        <template #empty>
          <OcspEmptyState
            v-if="!loading"
            :error="loadError"
            :title="loadError ? '请求日志读取失败' : '没有匹配的请求日志'"
            :description="loadError ? '请重试，当前不能确认是否存在匹配记录。' : '尝试清空筛选条件，或调整查询时间范围。'"
            ><el-button @click="loadError ? getList() : resetQuery()">{{ loadError ? '重新加载' : '重置筛选' }}</el-button></OcspEmptyState
          >
        </template>
        <el-table-column prop="requestTime" label="请求时间" min-width="170" />
        <el-table-column label="序列号" min-width="165"
          ><template #default="{ row }"
            ><OcspCopy v-if="row.certSerialNumber" label="序列号" :value="row.certSerialNumber" /><span v-else>—</span></template
          ></el-table-column
        >
        <el-table-column label="证书状态" width="115"
          ><template #default="{ row }"
            ><el-tag
              v-if="row.certStatus"
              :type="row.certStatus === 'GOOD' ? 'success' : row.certStatus === 'REVOKED' ? 'danger' : 'warning'"
              size="small"
              >{{ row.certStatus }}</el-tag
            ><span v-else>—</span></template
          ></el-table-column
        >
        <el-table-column prop="responseStatus" label="协议响应" min-width="185" />
        <el-table-column prop="caId" label="CA ID" min-width="190" />
        <el-table-column prop="responderId" label="响应者" width="90" />
        <el-table-column prop="clientIp" label="客户端 IP" min-width="130" />
        <el-table-column label="Nonce" width="80">
          <template #default="{ row }">{{ row.hasNonce ? '有' : '无' }}</template>
        </el-table-column>
        <el-table-column label="操作" width="135" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row.id)">详情</el-button>
            <el-button v-if="row.caId && row.certSerialNumber && findEntry('诊断工具')" link type="primary" @click="diagnose(row)">诊断</el-button>
          </template>
        </el-table-column>
      </el-table>
      <pagination v-show="total > 0" v-model:page="query.pageNum" v-model:limit="query.pageSize" :total="total" @pagination="getList" />
    </el-card>

    <el-collapse
      ><el-collapse-item title="日志保留与清理" name="retention"><RetentionPanel /></el-collapse-item
    ></el-collapse>
    <el-drawer v-model="detailVisible" title="请求日志详情" size="min(560px, 100vw)">
      <el-descriptions v-if="detail" :column="1" border>
        <el-descriptions-item label="请求时间">{{ detail.requestTime }}</el-descriptions-item>
        <el-descriptions-item label="序列号">{{ detail.certSerialNumber }}</el-descriptions-item>
        <el-descriptions-item label="证书状态">{{ detail.certStatus }}</el-descriptions-item>
        <el-descriptions-item label="响应状态">{{ detail.responseStatus }}</el-descriptions-item>
        <el-descriptions-item label="CA ID">{{ detail.caId }}</el-descriptions-item>
        <el-descriptions-item label="响应者">{{ detail.responderId }}</el-descriptions-item>
        <el-descriptions-item label="客户端 IP">{{ detail.clientIp || '-' }}</el-descriptions-item>
        <el-descriptions-item label="User-Agent">{{ detail.userAgent || '-' }}</el-descriptions-item>
        <el-descriptions-item label="Nonce">{{ detail.hasNonce ? '有' : '无' }}</el-descriptions-item>
      </el-descriptions>
    </el-drawer>
  </div>
</template>

<script setup name="OcspRequestLog" lang="ts">
import OcspPageHeader from '@/views/ocsp/components/OcspPageHeader.vue';
import OcspEmptyState from '@/views/ocsp/components/OcspEmptyState.vue';
import OcspCopy from '../components/OcspCopy.vue';
import { useOcspNavigation } from '@/utils/useOcspNavigation';
import { useRoute } from 'vue-router';
import { watch, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { normalizeOptionalOcspId } from '@/utils/ocspIdentifier';
import { exportOcspRequestLogs, getOcspRequestLog, pageOcspRequestLogs } from '@/api/ocsp/log';
import RetentionPanel from '@/views/ocsp/components/RetentionPanel.vue';
import type { OcspRequestLog, OcspRequestLogPageQry } from '@/api/ocsp/types';

const loading = ref(false);
const loadError = ref(false);
const rows = ref<OcspRequestLog[]>([]);
const total = ref(0);
const detailVisible = ref(false);
const detail = ref<OcspRequestLog | null>(null);
const timeRange = ref<string[]>([]);
const query = reactive<OcspRequestLogPageQry>({
  pageNum: 1,
  pageSize: 20,
  certSerialNumber: '',
  certStatus: '',
  responseStatus: '',
  clientIp: '',
  hasNonce: null
});

const buildQry = (): OcspRequestLogPageQry | null => {
  try {
    return {
      ...query,
      caId: normalizeOptionalOcspId(query.caId),
      responderId: normalizeOptionalOcspId(query.responderId),
      requestTimeFrom: timeRange.value?.[0],
      requestTimeTo: timeRange.value?.[1]
    };
  } catch {
    ElMessage.warning('CA ID 和响应者 ID 必须为有效正整数');
    return null;
  }
};

const { findEntry, openEntry } = useOcspNavigation();
const route = useRoute();
const responseCodes = ['SUCCESS', 'MALFORMED_REQUEST', 'INTERNAL_ERROR', 'TRY_LATER', 'SIG_REQUIRED', 'UNAUTHORIZED'];
const periods = [
  { key: '1h', text: '最近 1 小时', hours: 1 },
  { key: '24h', text: '最近 24 小时', hours: 24 },
  { key: '7d', text: '最近 7 天', hours: 168 }
];
const shortcuts = periods.map((period) => ({ ...period, value: () => [new Date(Date.now() - period.hours * 3600000), new Date()] }));
const localTime = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace('T', ' ');
const diagnose = (row: OcspRequestLog) => {
  try {
    const caId = normalizeOptionalOcspId(row.caId);
    if (caId && row.certSerialNumber) openEntry('诊断工具', { caId, serialNumber: row.certSerialNumber });
  } catch {
    ElMessage.warning('请使用完整 CA ID 进行诊断');
  }
};
let request = 0;
const getList = async () => {
  const current = ++request;
  const qry = buildQry();
  if (!qry) {
    loading.value = false;
    return;
  }
  loading.value = true;
  loadError.value = false;
  try {
    const page = await pageOcspRequestLogs(qry);
    if (current !== request) return;
    rows.value = page?.records || [];
    total.value = page?.total || 0;
  } catch {
    if (current !== request) return;
    rows.value = [];
    total.value = 0;
    loadError.value = true;
  } finally {
    if (current === request) loading.value = false;
  }
};

const handleQuery = () => {
  query.pageNum = 1;
  getList();
};

const resetQuery = () => {
  timeRange.value = [];
  query.certSerialNumber = '';
  query.certStatus = '';
  query.responseStatus = '';
  query.clientIp = '';
  query.hasNonce = null;
  query.caId = '';
  query.responderId = '';
  handleQuery();
};

const openDetail = async (id: number) => {
  detail.value = await getOcspRequestLog(id);
  detailVisible.value = true;
};

const handleExport = async () => {
  const qry = buildQry();
  if (!qry) return;
  const blob = (await exportOcspRequestLogs(qry)) as unknown as Blob;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'ocsp-request-logs.csv';
  link.click();
  URL.revokeObjectURL(url);
  ElMessage.success('已导出');
};

const applyFilters = (filters: Record<string, unknown>) => {
  const period = shortcuts.find((item) => item.key === filters.range);
  timeRange.value = period ? period.value().map(localTime) : [];
  query.caId = typeof filters.caId === 'string' ? filters.caId : '';
  query.responderId = typeof filters.responderId === 'string' ? filters.responderId : '';
  query.certStatus = typeof filters.certStatus === 'string' && ['GOOD', 'REVOKED', 'UNKNOWN'].includes(filters.certStatus) ? filters.certStatus : '';
  query.certSerialNumber = '';
  query.responseStatus = '';
  query.clientIp = '';
  query.hasNonce = null;
  handleQuery();
};
const logPath = route.path;
watch(
  () => route.query,
  (filters) => {
    if (route.path === logPath) applyFilters(filters);
  },
  { immediate: true }
);
</script>

<style scoped>
.ocsp-page {
  padding: 24px;
}
@media (max-width: 760px) {
  .ocsp-page :deep(.el-form-item) {
    max-width: 100%;
    margin-right: 0;
  }
  .ocsp-page :deep(.el-range-editor) {
    max-width: 100%;
    width: 100%;
  }
  .ocsp-page {
    padding: 12px;
  }
}
.mb16 {
  margin-bottom: 16px;
}
</style>
