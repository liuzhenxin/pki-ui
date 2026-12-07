<template>
  <section v-if="timeline" v-loading="loading" :aria-label="auditEntries ? '审核与通知时间轴' : '网关通知时间轴'">
    <el-empty v-if="!timelineEntries.length && !intakeTime && !loading" :description="auditEntries ? '暂无审核及通知记录' : '暂无通知记录'" :image-size="52" />
    <el-timeline v-else>
      <el-timeline-item v-for="entry in timelineEntries" :key="entry.key" :timestamp="displayTime(entry.time)"
        :type="entry.kind === 'audit' ? entry.audit.color : entry.color">
        <span v-if="entry.kind === 'audit'">{{ entry.audit.text }}</span>
        <div v-else class="timeline-notice">
          <strong>
            <template v-if="entry.stage">{{ entry.stage }} → </template>
            {{ entry.notice.trigger }} · {{ labels[entry.notice.category] || entry.notice.category }}
          </strong>
          <div v-for="role in entry.roles" :key="role.role" class="timeline-role">
            <div>{{ roleName(role.role, entry.notice.category) }}<span v-if="role.duplicateOwner">（与管理员为同一人，已跳过重复通知）</span></div>
            <div v-for="channel in role.channels" :key="channel.channel" class="timeline-channel">
              <span>{{ channelName(channel.channel) }}</span>
              <div v-for="row in channel.rows" :key="row.id" class="timeline-delivery">
                <span v-if="row.recipient">{{ row.recipient }}</span>
                <el-tag size="small" :type="resultColor(row.status)">{{ publicNoticeStatus(row.status) }}</el-tag>
                <span v-if="deliveryMessage(row)">{{ deliveryMessage(row) }}</span>
                <span v-if="row.gatewayTraceId">网关追踪 ID：{{ row.gatewayTraceId }}</span>
                <el-button link type="primary" @click="detail = row">查看通知内容</el-button>
              </div>
            </div>
          </div>
        </div>
      </el-timeline-item>
      <el-timeline-item v-if="intakeTime" :timestamp="displayTime(intakeTime)" type="primary">录入台账</el-timeline-item>
    </el-timeline>
  </section>
  <el-table v-else v-loading="loading" :data="rows" size="small" row-key="id" empty-text="暂无通知记录">
    <el-table-column label="渠道" width="88">
      <template #default="{ row }">{{ channelName(row.channel) }}</template>
    </el-table-column>
    <el-table-column label="通知类型" width="134">
      <template #default="{ row }">{{ labels[row.category] || row.category }}</template>
    </el-table-column>
    <el-table-column label="触发方式" prop="trigger" width="90" />
    <el-table-column label="状态" width="110">
      <template #default="{ row }"
        ><el-tag :type="resultColor(row.status)">{{ publicNoticeStatus(row.status) }}</el-tag></template
      >
    </el-table-column>
    <el-table-column label="标题" prop="title" min-width="140" show-overflow-tooltip />
    <el-table-column label="收件人" prop="recipient" min-width="100" show-overflow-tooltip />
    <el-table-column label="记录时间" width="170">
      <template #default="{ row }">{{ row.time?.replace('T', ' ').slice(0, 19) || '-' }}</template>
    </el-table-column>
    <el-table-column v-if="certificateId" label="分发时间" width="170">
      <template #default="{ row }">{{ row.sendTime?.replace('T', ' ').slice(0, 19) || '-' }}</template>
    </el-table-column>
    <el-table-column label="网关追踪 ID" prop="gatewayTraceId" min-width="135" show-overflow-tooltip />
    <el-table-column label="说明" min-width="145" show-overflow-tooltip>
      <template #default="{ row }">{{ deliveryMessage(row) || '-' }}</template>
    </el-table-column>
    <el-table-column label="操作" :width="!certificateId && module !== 'root' ? 118 : 90" align="center" fixed="right">
      <template #default="{ row }">
        <CertRowAction label="查看通知内容" icon="Document" @click="detail = row" />
        <CertRowAction v-if="!certificateId" label="查看证书详情" icon="View" @click="openCertificate(row)" />
        <CertRowAction
          v-if="!certificateId && module !== 'root' && row.category === 'DEPARTURE' && row.status === 4"
          v-hasPermi="module === 'intranet' ? ['ra:intranet-cert:remind'] : ['ra:public-cert:edit', 'ra:public-cert:audit']"
          label="重发离职通知" icon="RefreshRight" :disabled="retrying" @click="retryDeparture(row)" />
      </template>
    </el-table-column>
  </el-table>
  <el-button link type="primary" :loading="loading" @click="loadLogs()">刷新记录</el-button>
  <el-button v-if="hasMore" :loading="loading" @click="loadMore">加载更早记录</el-button>
  <el-dialog :model-value="!!detail" title="通知详情" width="min(680px, 94vw)" append-to-body @close="detail = undefined">
    <el-descriptions v-if="detail" :column="1" border>
      <el-descriptions-item label="标题">{{ detail.title }}</el-descriptions-item>
      <el-descriptions-item label="收件人">{{ detail.recipient || '-' }}</el-descriptions-item>
      <el-descriptions-item label="正文"
        ><div class="notice-content">{{ detail.content || '-' }}</div></el-descriptions-item
      >
      <el-descriptions-item label="分发时间">{{ detail.sendTime?.replace('T', ' ').slice(0, 19) || '-' }}</el-descriptions-item>
      <el-descriptions-item label="发送结果">
        <el-tag :type="resultColor(detail.status)">{{ publicNoticeStatus(detail.status) }}</el-tag>
        <span v-if="deliveryMessage(detail)"> {{ deliveryMessage(detail) }}</span>
      </el-descriptions-item>
      <el-descriptions-item v-if="detail.gatewayTraceId" label="网关追踪 ID">{{ detail.gatewayTraceId }}</el-descriptions-item>
    </el-descriptions>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { listBusinessDeliveryLogs, retryUnknownDeparture, type BusinessDeliveryLog, type NoticeModule } from '@/api/ra/businessNoticeSettings';
import { publicNoticeStatus } from '@/utils/publicCertForm';
import { mergeBusinessNoticeTimeline, type BusinessAuditTimelineEntry } from '@/utils/businessNoticeTimeline';
import CertRowAction from './CertRowAction.vue';

const props = defineProps<{
  module: NoticeModule;
  certificateId?: string | number;
  timeline?: boolean;
  intakeTime?: string;
  auditEntries?: BusinessAuditTimelineEntry[];
}>();
const emit = defineEmits<{ certificate: [id: string | number]; loaded: [logs: BusinessDeliveryLog[]] }>();
const retrying = ref(false);

async function retryDeparture(row: BusinessDeliveryLog) {
  if (props.module === 'root' || retrying.value) return;
  retrying.value = true;
  try {
    const confirmed = await ElMessageBox.confirm('请先核对网关回执。确认重发这份离职通知？', '重发离职通知').then(() => true, () => false);
    if (!confirmed) return;
    await retryUnknownDeparture(props.module, row.id);
    ElMessage.success('已提交手动重发');
    await loadLogs();
  } finally {
    retrying.value = false;
  }
}
function displayTime(value?: string) {
  return value?.replace('T', ' ').slice(0, 19) || '-';
}
function resultColor(status: number) {
  switch (status) {
    case 1: return 'success';
    case 2: return 'danger';
    case 3: return 'primary';
    case 4: return 'warning';
    default: return 'info';
  }
}
function deliveryMessage(row: BusinessDeliveryLog) {
  if (row.skipReason === 'SAME_PERSON') return '与证书使用人或维护人为同一人，已跳过重复通知';
  return row.status === 1 ? undefined : row.message;
}
function roleName(role: string, category: string) {
  if (role === 'admin') return '证书管理员';
  if (role !== 'owner') return '通知记录';
  if (category === 'APPROVAL_RESULT') return '申请人';
  return props.module === 'public' ? '证书维护人' : '证书使用人';
}
function openCertificate(row: BusinessDeliveryLog) {
  if (row.certificateAvailable === false) {
    ElMessage.warning('原证书信息已删除或不存在');
    return;
  }
  emit('certificate', row.certificateId);
}
function channelName(channel: string) {
  return ({ email: '邮件', dingtalk: '钉钉', suppressed: '过期提醒' } as Record<string, string>)[channel] || channel;
}
const rows = ref<BusinessDeliveryLog[]>([]);
const timelineEntries = computed(() => mergeBusinessNoticeTimeline(props.auditEntries || [], rows.value));
const detail = ref<BusinessDeliveryLog>();
const loading = ref(false);
const hasMore = ref(false);
let requestVersion = 0;
const labels: Record<string, string> = {
  EXPIRY: '证书状态提醒',
  EXPIRY_MANUAL: '证书状态提醒',
  DEPARTURE: '员工离职提醒',
  APPROVAL_RESULT: '审批结果提醒',
  APPROVAL_PENDING: '待审批通知'
};
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let pagesLoaded = 1;
const hasPending = () => rows.value.some(row => row.status === 0 || row.status === 3);

function queueRefresh() {
  clearTimeout(refreshTimer);
  if (hasPending()) refreshTimer = setTimeout(() => void loadLogs(undefined, true), 5000);
}

async function loadLogs(beforeId?: string | number, background = false) {
  clearTimeout(refreshTimer);
  const version = ++requestVersion;
  if (!background) loading.value = true;
  const pageCount = beforeId == null ? pagesLoaded : 1;
  let cursor = beforeId;
  const next: BusinessDeliveryLog[] = [];
  let more = false;
  try {
    for (let page = 0; page < pageCount; page++) {
      const response = await listBusinessDeliveryLogs(props.module, props.certificateId, cursor);
      if (version !== requestVersion) return;
      const batch: BusinessDeliveryLog[] = response?.data?.data ?? response?.data ?? [];
      next.push(...batch);
      more = batch.length === 100;
      if (!more) break;
      cursor = batch.at(-1)?.id;
    }
    rows.value = beforeId == null ? next : [...rows.value, ...next];
    if (beforeId != null) pagesLoaded++;
    hasMore.value = more;
    if (detail.value) detail.value = rows.value.find(row => row.id === detail.value?.id) ?? detail.value;
    emit('loaded', rows.value);
  } catch {
    // The request interceptor displays the API error.
  } finally {
    if (version === requestVersion) {
      loading.value = false;
      queueRefresh();
    }
  }
}
function loadMore() {
  const last = rows.value.at(-1);
  if (last && !loading.value) void loadLogs(last.id);
}
watch(
  () => [props.module, props.certificateId],
  () => {
    rows.value = [];
    pagesLoaded = 1;
    detail.value = undefined;
    hasMore.value = false;
    void loadLogs();
  },
  { immediate: true }
);
onBeforeUnmount(() => {
  requestVersion++;
  clearTimeout(refreshTimer);
});
</script>

<style scoped>
.notice-content {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.timeline-notice {
  overflow-wrap: anywhere;
}
.timeline-role,
.timeline-channel {
  margin: 4px 0 0 12px;
}
.timeline-channel {
  display: grid;
  grid-template-columns: 3em minmax(0, 1fr);
  gap: 2px 8px;
}
.timeline-delivery {
  grid-column: 2;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}
</style>
