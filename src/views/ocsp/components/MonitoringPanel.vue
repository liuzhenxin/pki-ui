<template>
  <el-card shadow="never" class="panel"
    ><template #header
      ><div class="header">
        <b>一致性监控与告警</b>
        <div class="header-actions">
          <el-button :loading="loading" @click="load">刷新数据</el-button>
          <div v-hasPermi="['ocsp:monitoring:run']" class="header-actions">
            <el-button
              v-for="action in actions"
              :key="action.key"
              :loading="running === action.key"
              :disabled="!!running && running !== action.key"
              @click="run(action)"
            >
              {{ action.label }}
            </el-button>
          </div>
        </div>
      </div></template
    >
    <el-alert v-if="checkError" class="summary-error" type="error" :title="checkError" :closable="false" show-icon />
    <el-row :gutter="12" v-loading="loading"
      ><el-col v-for="item in cards" :key="item.label" :xs="12" :sm="8" :lg="4"
        ><div class="monitor-metric">
          <span>{{ item.label }}</span
          ><strong>{{ item.value }}</strong>
        </div></el-col
      ></el-row
    >
    <el-tabs v-model="tab" @tab-change="load"><el-tab-pane label="未恢复告警" name="open" /><el-tab-pane label="历史" name="history" /></el-tabs>
    <el-alert v-if="summaryError" type="error" title="监控摘要读取失败，当前状态未确认" :closable="false" class="summary-error" />
    <el-table v-loading="loading" :data="orderedAlerts" border
      ><template #empty
        ><OcspEmptyState
          v-if="!loading"
          :error="alertsError"
          :title="alertsError ? '告警读取失败' : tab === 'history' ? '暂无历史告警' : '暂无未恢复告警'"
          :description="alertsError ? '请重新加载，不能将读取失败视为没有告警。' : '当前查询未返回告警记录，服务健康请结合诊断结果判断。'"
          ><el-button v-if="alertsError" @click="load">重新加载</el-button></OcspEmptyState
        ></template
      ><el-table-column prop="lastSeenTime" label="最后出现" width="170" /><el-table-column prop="severity" label="级别" width="90"
        ><template #default="{ row }"
          ><el-tag :type="row.severity === 'ERROR' ? 'danger' : row.severity === 'WARN' ? 'warning' : 'info'">{{ row.severity }}</el-tag></template
        ></el-table-column
      ><el-table-column prop="code" label="代码" width="220" /><el-table-column prop="componentKey" label="组件" min-width="150" /><el-table-column
        prop="safeMessage"
        label="告警内容"
        min-width="180"
      /><el-table-column label="证据" min-width="220"
        ><template #default="{ row }"
          ><span class="evidence">{{ safeEvidence(row.evidence) }}</span></template
        ></el-table-column
      >
      <el-table-column v-if="findEntry('请求日志') || findEntry('诊断工具') || findEntry('响应者管理')" label="排查" fixed="right" width="142">
        <template #default="{ row }">
          <el-button
            v-if="alertTarget(row).responderId && findEntry('响应者管理')"
            link
            type="primary"
            @click="openEntry('响应者管理', { id: alertTarget(row).responderId })"
            >响应者</el-button
          >
          <el-button v-if="alertTarget(row).caId && findEntry('诊断工具')" link type="primary" @click="openEntry('诊断工具', alertTarget(row))"
            >诊断</el-button
          >
          <el-button
            v-if="findEntry('请求日志') && (alertTarget(row).caId || alertTarget(row).responderId)"
            link
            type="primary"
            @click="openEntry('请求日志', alertTarget(row))"
            >日志</el-button
          >
          <span v-if="!alertTarget(row).caId && !alertTarget(row).responderId">—</span>
        </template>
      </el-table-column>
    </el-table>
  </el-card>
</template>
<script setup lang="ts">
import OcspEmptyState from './OcspEmptyState.vue';
import { computed, onMounted, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { getOcspMonitoringSummary, listOcspAlerts, runOcspMonitoring } from '@/api/ocsp/operations';
import type { OcspAlert, OcspMonitoringSummary } from '@/api/ocsp/types';

import { useOcspNavigation } from '@/utils/useOcspNavigation';
const { findEntry, openEntry } = useOcspNavigation();
const alertTarget = (row: OcspAlert): Record<string, string> => {
  const match = /^(ca|responder)-([1-9]\d{0,18})$/.exec(row.componentKey || '');
  if (match?.[1] === 'responder' && row.componentType === 'SIGNER') return { responderId: match[2] };
  if (match?.[1] === 'ca' && row.componentType === 'SOURCE') return { caId: match[2] };
  return {};
};
const actions = [
  { key: 'source-health', label: '检查来源' },
  { key: 'consistency', label: '检查一致性' },
  { key: 'alerts', label: '重新评估告警' }
] as const;
type MonitoringAction = (typeof actions)[number];

const loading = ref(false),
  running = ref<MonitoringAction['key']>(),
  tab = ref('open');
const summary = ref<OcspMonitoringSummary>();
const summaryError = ref(false);
const alertsError = ref(false);
const alerts = ref<OcspAlert[]>([]);
const severityRank: Record<string, number> = { ERROR: 0, WARN: 1 };
const orderedAlerts = computed(() =>
  tab.value === 'history'
    ? alerts.value
    : [...alerts.value].sort(
        (a, b) =>
          (severityRank[a.severity || ''] ?? 2) - (severityRank[b.severity || ''] ?? 2) || (b.lastSeenTime || '').localeCompare(a.lastSeenTime || '')
      )
);
const checkError = ref('');
let loadVersion = 0;
const cards = computed(() => [
  { label: '未恢复告警', value: summary.value?.openAlertCount ?? '-' },
  { label: '来源', value: summary.value?.sourceAlertCount ?? '-' },
  { label: '签名', value: summary.value?.signerAlertCount ?? '-' },
  { label: 'SLO', value: summary.value?.sloAlertCount ?? '-' },
  { label: '合成检查', value: summary.value?.syntheticAlertCount ?? '-' },
  { label: '最严重', value: summary.value?.worstSeverity || '-' }
]);
const safeEvidence = (v?: string) => {
  if (!v) return '-';
  try {
    return JSON.stringify(JSON.parse(v));
  } catch {
    return v;
  }
};
const load = async () => {
  const version = ++loadVersion;
  loading.value = true;
  summaryError.value = false;
  alertsError.value = false;
  summary.value = undefined;
  alerts.value = [];
  const [summaryResult, alertsResult] = await Promise.allSettled([getOcspMonitoringSummary(), listOcspAlerts(tab.value === 'history')]);
  if (version !== loadVersion) return;
  if (summaryResult.status === 'fulfilled') summary.value = summaryResult.value;
  else summaryError.value = true;
  if (alertsResult.status === 'fulfilled') alerts.value = alertsResult.value;
  else alertsError.value = true;
  loading.value = false;
};
const run = async (action: MonitoringAction) => {
  if (running.value) return;
  running.value = action.key;
  checkError.value = '';
  try {
    await runOcspMonitoring(action.key);
    ElMessage.success(`${action.label}完成`);
    await load();
  } catch {
    checkError.value = `${action.label}失败，请重试。`;
  } finally {
    running.value = undefined;
  }
};
onMounted(load);
</script>
<style scoped>
.panel {
  margin-top: 16px;
}
.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.header-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.header-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.evidence {
  overflow-wrap: anywhere;
}
.monitor-metric {
  padding: 12px 0 20px;
}
.monitor-metric span {
  display: block;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.monitor-metric strong {
  display: block;
  margin-top: 6px;
  font-size: 24px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.summary-error {
  margin: 16px 0;
}
@media (max-width: 760px) {
  .header {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
