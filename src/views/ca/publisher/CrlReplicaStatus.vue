<template>
  <el-dialog v-model="visible" :title="'CRL 节点状态 · ' + publisher?.name" width="min(900px, 96vw)" append-to-body @close="stop">
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <el-alert v-else-if="warning" type="warning" :title="warning" :closable="false" />
    <el-table v-loading="loading" :data="rows" empty-text="暂无节点上报，请确认各 CA 实例已启动同步任务" max-height="360">
      <el-table-column label="节点" prop="node" min-width="145" />
      <el-table-column label="数据库编号" min-width="112">
        <template #default="{ row }">{{ row.databaseNumber ?? '—' }}</template>
      </el-table-column>
      <el-table-column label="本地编号" min-width="100">
        <template #default="{ row }">{{ row.localNumber ?? '—' }}</template>
      </el-table-column>
      <el-table-column label="同步状态" width="110">
        <template #default="{ row }">
          <el-tag :type="row.status === 'SYNCED' ? 'success' : row.status === 'FAILED' ? 'danger' : 'warning'">{{ labels[row.status] }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="最近检查" min-width="165">
        <template #default="{ row }">{{ new Date(Number(row.checkedAt)).toLocaleString('zh-CN', { hour12: false }) }}</template>
      </el-table-column>
      <el-table-column label="说明" prop="message" min-width="165" />
    </el-table>
    <p>显示最近 24 小时内上报的节点。立即同步会通知所有在线节点重新检查文件，不会签发新 CRL。</p>
    <template #footer>
      <el-button :disabled="loading" @click="refresh">刷新状态</el-button>
      <el-button v-hasPermi="['ca:crl:publish']" type="primary" :loading="sending" @click="sync">立即同步</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { getCrlReplicas, syncCrlReplicas, type CrlReplica } from '@/api/ca/publisher';
import type { PublisherCO } from '@/api/ca/publisher/types';

const visible = ref(false);
const loading = ref(false);
const sending = ref(false);
const error = ref('');
const publisher = ref<PublisherCO>();
const rows = ref<CrlReplica[]>([]);
const labels: Record<string, string> = { SYNCED: '已同步', WAITING: '等待签发', FAILED: '失败', STALE: '上报超时' };
const warning = computed(() => {
  if (!rows.value.length) return '';
  if (rows.value.some((r) => r.status !== 'SYNCED')) return '部分节点未同步，请检查节点状态和发布目录。';
  if (new Set(rows.value.map((r) => r.localNumber)).size > 1) return '节点间的 CRL 编号不一致，请核对发布结果。';
  if (rows.value.length === 1) return '仅一个节点上报，请核对其余节点是否在线。';
  return '';
});
let timer: ReturnType<typeof setInterval> | undefined;
let generation = 0;

function stop() {
  generation++;
  clearInterval(timer);
  sending.value = loading.value = false;
}
onBeforeUnmount(stop);

async function refresh() {
  if (!publisher.value || loading.value) return;
  const current = generation;
  loading.value = true;
  try {
    const result = await getCrlReplicas(publisher.value.id);
    if (current === generation) {
      rows.value = result.data || [];
      error.value = '';
    }
  } catch {
    if (current === generation) {
      error.value = '无法读取节点状态，请检查权限、发布者关联和 Redis 连接。';
      rows.value = [];
    }
  } finally {
    if (current === generation) loading.value = false;
  }
}

async function sync() {
  if (!publisher.value || sending.value) return;
  const current = generation;
  sending.value = true;
  try {
    const response = await syncCrlReplicas(publisher.value.id);
    if (current !== generation) return;
    if (Number(response.data) > 0) ElMessage.success('已发送同步通知，请以节点上报结果为准');
    else ElMessage.warning('当前没有在线订阅者，请检查各节点的同步任务');
  } catch {
    if (current === generation) ElMessage.error('发送同步通知失败');
  } finally {
    if (current === generation) sending.value = false;
  }
}
function open(row: PublisherCO) {
  stop();
  publisher.value = row;
  error.value = '';
  rows.value = [];
  visible.value = true;
  refresh();
  timer = setInterval(refresh, 5000);
}
defineExpose({ open });
</script>
