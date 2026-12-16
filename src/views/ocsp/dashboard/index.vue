<template>
  <div class="ocsp-dashboard">
    <OcspPageHeader title="服务概览" description="时间范围适用于请求统计，告警和配置展示当前状态。">
      <el-radio-group v-model="range" @change="loadSummary">
        <el-radio-button value="1h">1 小时</el-radio-button>
        <el-radio-button value="24h">24 小时</el-radio-button>
        <el-radio-button value="7d">7 天</el-radio-button>
      </el-radio-group>
      <el-button type="primary" :icon="Refresh" :loading="loading" @click="loadSummary">刷新</el-button>
    </OcspPageHeader>
    <section class="operations" aria-label="当前运行状态">
      <div class="operations-item">
        <strong>服务配置</strong>
        <div class="line" v-if="canSource">
          <span>已启用服务 CA</span> <b>{{ enabledCount ?? '—' }}</b>
          <el-button v-if="findEntry('按 CA 配置')" link type="primary" @click="openEntry('按 CA 配置')">查看配置</el-button>
        </div>
        <div class="line">
          <span>已启用响应者</span> <b>{{ summary?.activeResponderCount ?? '—' }}</b>
          <el-button v-if="findEntry('响应者管理')" link type="primary" @click="openEntry('响应者管理')">管理响应者</el-button>
        </div>
      </div>
      <div class="operations-item">
        <strong>待处理</strong>
        <div class="line" v-if="canSource">{{ drafts ? pendingDrafts + ' 份草稿未启用' : '草稿状态未知' }}</div>
        <div class="line">{{ summary ? unbound + ' 个响应者待关联' : '关联状态未知' }}</div>
        <div class="line" v-if="expiring.length">
          <el-tag type="warning" size="small">{{ expiring.length }} 张签名证书已过期或将在 30 天内到期</el-tag>
        </div>
      </div>
      <div v-if="canMonitor" class="operations-item">
        <div class="line">
          <strong>未恢复告警 {{ alerts?.length ?? '—' }}</strong>
          <el-button v-if="findEntry('运行监控')" link type="primary" @click="openEntry('运行监控')">运行监控</el-button>
        </div>
        <p v-if="!alerts">{{ loading ? '正在读取告警…' : '告警读取失败，状态未知' }}</p>
        <p v-else-if="!alerts.length">暂无未恢复告警</p>
        <div class="line" v-for="alert in alerts?.slice(0, 2)" :key="alert.id">
          <el-tag size="small" :type="alert.severity === 'ERROR' ? 'danger' : 'warning'">{{ alert.severity }}</el-tag>
          <span class="alert-text">{{ alert.safeMessage || alert.code }} · {{ alert.componentKey }}</span>
        </div>
      </div>
    </section>
    <el-alert v-if="loadError" class="summary-error" type="error" :closable="false" show-icon title="服务概览加载失败">
      无法读取所选时间范围的数据，请刷新重试。
    </el-alert>

    <section v-loading="loading" class="metrics" aria-label="请求指标">
      <div v-for="card in statCards" :key="card.label">
        <div>{{ card.label }}</div>
        <b>{{ card.value }}</b> {{ card.unit }}
        <div class="note">{{ card.desc }}</div>
      </div>
    </section>
    <el-row :gutter="20" class="mt20">
      <el-col :xs="24" :lg="16">
        <el-card v-loading="loading" shadow="never" class="panel-card">
          <template #header>
            <div class="card-header">
              <span>请求量趋势</span
              ><el-button v-if="findEntry('请求日志')" link type="primary" @click="openEntry('请求日志', { range })">查看日志</el-button>
            </div>
          </template>
          <div class="chart-panel">
            <div v-show="hasTrend" ref="lineChartRef" class="chart"></div>
            <OcspEmptyState v-if="summary && !hasTrend" title="暂无请求趋势数据" />
          </div>
        </el-card>
      </el-col>
      <el-col :xs="24" :lg="8">
        <el-card v-loading="loading" shadow="never" class="panel-card">
          <template #header>
            <div class="card-header">
              <span>证书状态分布</span
              ><el-button v-if="findEntry('请求日志')" link type="primary" @click="openEntry('请求日志', { range, certStatus: 'UNKNOWN' })"
                >查看 UNKNOWN</el-button
              >
            </div>
          </template>
          <div class="chart-panel">
            <div v-show="hasStatusBreakdown" ref="pieChartRef" class="chart"></div>
            <OcspEmptyState v-if="summary && !hasStatusBreakdown" title="暂无证书状态数据" />
          </div>
        </el-card>
      </el-col>
    </el-row>

    <el-row :gutter="20" class="mt20">
      <el-col :span="24">
        <el-card shadow="never" class="panel-card">
          <template #header>
            <div class="card-header"><span>响应者</span></div>
          </template>
          <el-table v-loading="loading" :data="summary?.responders ?? []" size="small">
            <template #empty>
              <OcspEmptyState v-if="summary" title="暂无响应者" />
              <span v-else-if="!loading">响应者信息暂不可用</span>
            </template>
            <el-table-column label="响应者" min-width="180">
              <template #default="{ row }"
                ><el-button link type="primary" v-if="findEntry('响应者管理')" @click="openEntry('响应者管理', { id: String(row.id) })">{{
                  row.name
                }}</el-button
                ><span v-else>{{ row.name }}</span></template
              >
            </el-table-column>
            <el-table-column label="关联 CA" min-width="170">
              <template #default="{ row }">{{ caNames.get(String(row.caId)) || row.caId || '未关联' }}</template>
            </el-table-column>
            <el-table-column label="签名类型" width="130"
              ><template #default="{ row }">{{ signerTypeLabel(row.signerType) }}</template></el-table-column
            >
            <el-table-column label="签名证书到期日 (UTC)" min-width="205"
              ><template #default="{ row }"
                >{{ certificateExpiry(row.signerNotAfter).date }}
                <el-tag size="small" v-if="certificateExpiry(row.signerNotAfter).label" :type="certificateExpiry(row.signerNotAfter).type">{{
                  certificateExpiry(row.signerNotAfter).label
                }}</el-tag></template
              ></el-table-column
            >
            <el-table-column label="状态" width="145" align="center">
              <template #default="{ row }">
                <el-tag :type="row.status === 'ACTIVE' ? 'success' : 'info'" size="small">{{ responderStatusLabel(row.status) }}</el-tag>
              </template>
            </el-table-column>
          </el-table>
        </el-card>
      </el-col>
    </el-row>
  </div>
</template>

<script setup name="OcspDashboard" lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import OcspPageHeader from '@/views/ocsp/components/OcspPageHeader.vue';
import { useOcspNavigation } from '@/utils/useOcspNavigation';
import { listServiceCaDrafts, type ServiceCaDraft } from '@/api/ocsp/serviceCa';
import { listOcspAlerts } from '@/api/ocsp/operations';
import auth from '@/plugins/auth';
import * as echarts from 'echarts';
import { Refresh } from '@element-plus/icons-vue';
import { getOcspDashboardSummary } from '@/api/ocsp/dashboard';
import type { OcspDashboardSummary, OcspAlert } from '@/api/ocsp/types';
import { responderStatusLabel, signerTypeLabel, certificateExpiry } from '@/utils/ocspPresentation';

import OcspEmptyState from '@/views/ocsp/components/OcspEmptyState.vue';

const { findEntry, openEntry } = useOcspNavigation();
const canMonitor = auth.hasPermi('ocsp:monitoring');
const canSource = auth.hasPermi('ocsp:source');
const drafts = ref<ServiceCaDraft[]>();
const alerts = ref<OcspAlert[]>();
const caNames = computed(() => new Map(drafts.value?.map((row) => [String(row.caId), row.publishedIssuerSubject || row.issuerSubject])));
const enabledCount = computed(() => drafts.value?.filter((row) => row.publishedVersion != null).length);
const pendingDrafts = computed(() => drafts.value?.filter((row) => String(row.version) !== String(row.publishedVersion)).length);
const unbound = computed(() => summary.value?.responders?.filter((row) => row.status === 'UNBOUND').length ?? 0);
const expiring = computed(() => summary.value?.responders?.filter((row) => certificateExpiry(row.signerNotAfter).label) || []);
const loadOperations = async (version: number) => {
  alerts.value = undefined;
  drafts.value = undefined;
  const [sources, open] = await Promise.allSettled([
    canSource ? Promise.resolve().then(() => listServiceCaDrafts()) : undefined,
    canMonitor ? Promise.resolve().then(() => listOcspAlerts()) : undefined
  ]);
  if (version !== loadVersion) return;
  if (sources.status === 'fulfilled') drafts.value = sources.value;
  if (open.status === 'fulfilled') alerts.value = open.value?.slice().sort((a, b) => (b.lastSeenTime || '').localeCompare(a.lastSeenTime || ''));
};
const loading = ref(true);
const loadError = ref(false);
const range = ref('24h');
const summary = ref<OcspDashboardSummary>();
const lineChartRef = ref<HTMLElement | null>(null);
const pieChartRef = ref<HTMLElement | null>(null);
let lineChart: echarts.ECharts | null = null;
let pieChart: echarts.ECharts | null = null;
let loadVersion = 0;

const unknownRatio = computed(() => {
  const data = summary.value;
  return data && Number(data.requestCount) > 0 ? Math.round((data.unknownCount / data.requestCount) * 1000) / 10 : undefined;
});

const successRatio = computed(() => {
  const data = summary.value;
  return data && Number(data.requestCount) > 0 ? Math.round((data.successCount / data.requestCount) * 1000) / 10 : undefined;
});

const hasTrend = computed(() => Number(summary.value?.requestCount) > 0 && Boolean(summary.value?.series?.length));
const hasStatusBreakdown = computed(() => ['GOOD', 'REVOKED', 'UNKNOWN'].some((status) => Number(summary.value?.statusPie?.[status]) > 0));

const statCards = computed(() => [
  {
    label: '请求总数',
    value: summary.value?.requestCount ?? '—',
    unit: summary.value ? '次' : undefined,
    desc: summary.value && !Number(summary.value.requestCount) ? '所选时段暂无请求' : ''
  },
  {
    label: '协议响应成功率',
    value: successRatio.value ?? '—',
    unit: successRatio.value === undefined ? undefined : '%',
    desc: summary.value ? summary.value.successCount + ' 次成功响应' : ''
  },
  {
    label: '协议失败',
    value: summary.value ? Number(summary.value.requestCount) - Number(summary.value.successCount) : '—',
    unit: summary.value ? '次' : undefined,
    desc: '不含成功响应中的 UNKNOWN'
  },
  {
    label: '证书状态 UNKNOWN',
    value: summary.value?.unknownCount ?? '—',
    unit: summary.value ? '次' : undefined,
    desc: unknownRatio.value === undefined ? '' : '占请求量 ' + unknownRatio.value + '%'
  }
]);

const renderCharts = () => {
  if (lineChartRef.value && hasTrend.value) {
    lineChart = lineChart || echarts.init(lineChartRef.value);
    const series = summary.value?.series ?? [];
    lineChart.setOption({
      tooltip: { trigger: 'axis' },
      color: ['#3976ce', '#d05252', '#d48b24'],
      legend: { data: ['SUCCESS', 'MALFORMED', '其他'], bottom: 0 },
      grid: { left: 40, right: 20, top: 24, bottom: 48 },
      xAxis: { type: 'category', data: series.map((item) => item.hour) },
      yAxis: { type: 'value', minInterval: 1 },
      series: [
        { name: 'SUCCESS', type: 'line', smooth: true, data: series.map((item) => item.success) },
        { name: 'MALFORMED', type: 'line', smooth: true, data: series.map((item) => item.malformed || 0) },
        { name: '其他', type: 'line', smooth: true, data: series.map((item) => item.other) }
      ]
    });
    lineChart.resize();
  }
  if (pieChartRef.value && hasStatusBreakdown.value) {
    pieChart = pieChart || echarts.init(pieChartRef.value);
    const pie = summary.value?.statusPie ?? {};
    pieChart.setOption({
      tooltip: { trigger: 'item' },
      legend: { bottom: 0, left: 'center', itemWidth: 10, itemHeight: 10, formatter: (name: string) => name + ' ' + (pie[name] || 0) },
      color: ['#359c79', '#d05252', '#d48b24'],
      series: [
        {
          name: '证书状态',
          type: 'pie',
          label: { show: false },
          labelLine: { show: false },
          radius: ['48%', '72%'],
          center: ['50%', '44%'],
          data: [
            { name: 'GOOD', value: pie.GOOD || 0 },
            { name: 'REVOKED', value: pie.REVOKED || 0 },
            { name: 'UNKNOWN', value: pie.UNKNOWN || 0 }
          ]
        }
      ]
    });
    pieChart.resize();
  }
};

const loadSummary = async () => {
  const version = ++loadVersion;
  loading.value = true;
  loadError.value = false;
  summary.value = undefined;
  try {
    const [data] = await Promise.all([getOcspDashboardSummary(range.value), loadOperations(version)]);
    if (version !== loadVersion) return;
    if (data?.requestCount == null || data.successCount == null || data.unknownCount == null || data.activeResponderCount == null) {
      loadError.value = true;
      return;
    }
    summary.value = data;
  } catch {
    if (version === loadVersion) loadError.value = true;
  } finally {
    if (version === loadVersion) loading.value = false;
  }
  await nextTick();
  if (version === loadVersion) renderCharts();
};

const handleResize = () => {
  lineChart?.resize();
  pieChart?.resize();
};

onMounted(() => {
  window.addEventListener('resize', handleResize);
  void loadSummary();
});

onUnmounted(() => {
  loadVersion++;
  window.removeEventListener('resize', handleResize);
  lineChart?.dispose();
  pieChart?.dispose();
});
</script>

<style scoped>
.ocsp-dashboard {
  padding: 24px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-primary);
}
.operations,
.metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
  background: var(--el-bg-color);
  margin-bottom: 16px;
  gap: 1px;
}
.operations-item,
.metrics > div {
  padding: 16px 20px;
  overflow-wrap: anywhere;
}
.operations-item + .operations-item,
.metrics > div + div {
  border-left: 1px solid var(--el-border-color-lighter);
}
.operations-item strong,
.card-header {
  font-size: 15px;
  font-weight: 600;
}
.line,
.card-header {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: space-between;
  flex-wrap: wrap;
}
.line {
  line-height: 1.6;
  margin-top: 6px;
}
.line > b {
  margin-right: auto;
}
.line:first-child {
  margin-top: 0;
}
.alert-text {
  flex: 1;
}
.metrics {
  grid-template-columns: repeat(4, 1fr);
  color: var(--el-text-color-regular);
}
.metrics b {
  font-size: 28px;
  line-height: 1.65;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.note,
.operations-item p {
  color: var(--el-text-color-regular);
  font-size: 12px;
}
.chart-panel,
.chart {
  height: 245px;
}
.panel-card {
  margin-bottom: 16px;
}
.summary-error {
  margin-bottom: 16px;
}
@media (max-width: 760px) {
  .ocsp-dashboard {
    padding: 12px;
  }
  .operations-item + .operations-item {
    border-left: 0;
    border-top: 1px solid var(--el-border-color-lighter);
  }
  .metrics > div:nth-child(odd) {
    border-left: 0;
  }
  .metrics > div:nth-child(n + 3) {
    border-top: 1px solid var(--el-border-color-lighter);
  }
  .metrics {
    grid-template-columns: repeat(2, 1fr);
  }
  .metrics > div {
    padding: 12px;
  }
  .metrics b {
    font-size: 22px;
  }
}
</style>
