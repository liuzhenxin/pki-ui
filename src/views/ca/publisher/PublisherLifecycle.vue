<template>
  <el-dialog
    v-model="visible"
    :title="labels[action] + '发布者'"
    width="min(850px,96vw)"
    append-to-body
    :close-on-click-modal="false"
    :show-close="!saving"
    :close-on-press-escape="!saving"
  >
    <el-alert :type="action === 'delete' ? 'error' : 'warning'" :closable="false" show-icon :title="notice[action]" />
    <p v-if="action !== 'enable'">外部发布表、已发布的证书数据、CA 证书和投递历史均会保留。</p>
    <el-table v-loading="loading" :data="items" max-height="350" border class="impact-table">
      <el-table-column prop="name" label="发布者" min-width="140" show-overflow-tooltip />
      <el-table-column label="目标表 / 类型" min-width="145" show-overflow-tooltip
        ><template #default="{ row }">{{ row.tableName || row.type }}</template></el-table-column
      >
      <el-table-column label="关联根 CA" prop="roots" align="center" width="104" />
      <el-table-column label="待发布" prop="pending" align="center" width="85" />
      <el-table-column label="处理中" prop="processing" align="center" width="85" />
      <el-table-column label="历史同步" prop="history" align="center" width="98" />
      <el-table-column label="过期扫描" prop="expiry" align="center" width="98" />
    </el-table>
    <p v-if="changed" class="status-warning">发布者状态已变化，请关闭窗口并刷新列表。</p>
    <template #footer>
      <el-button :disabled="saving" @click="visible = false">取消</el-button>
      <el-button :type="action === 'delete' ? 'danger' : 'primary'" :loading="saving" :disabled="loading || !items.length || changed" @click="confirm"
        >确认{{ labels[action] }}</el-button
      >
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { previewPublisherImpact, changePublisherStatus, removePublisher, type PublisherImpact } from '@/api/ca/publisher';
import type { PublisherCO } from '@/api/ca/publisher/types';

const labels = { enable: '启用', disable: '停用', delete: '删除' };
const notice = {
  enable: '恢复按当前策略发布和处理过期证书。已取消的任务不会自动重试，停用期间的证书可通过历史同步补发。',
  disable: '等待已开始的投递结束，取消待发布任务，停止历史同步和过期扫描。保留根 CA 关联，之后可以重新启用。',
  delete: '解除根 CA 关联并删除发布者配置。删除后无法在此页面恢复。'
};
type Action = keyof typeof labels;
const emit = defineEmits<{ changed: [] }>();
const action = ref<Action>('disable');
const loading = ref(false);
const saving = ref(false);
const visible = ref(false);
const items = ref<PublisherImpact[]>([]);
const changed = computed(() => items.value.some((item) => item.enabled !== (action.value === 'disable')));
let requestId = 0;
async function open(next: Action, rows: PublisherCO[]) {
  if (!rows.length || saving.value) return;
  const current = ++requestId;
  action.value = next;
  items.value = [];
  visible.value = true;
  loading.value = true;
  try {
    const ids = rows.map((row) => row.id);
    const { data } = await previewPublisherImpact(ids);
    if (current !== requestId) return;
    if (data?.length !== ids.length || !ids.every((id) => data.some((row) => String(row.id) === String(id)))) {
      ElMessage.warning('发布者列表已变化，请刷新后重试');
      visible.value = false;
      return;
    }
    items.value = data;
  } catch {
    if (current === requestId) visible.value = false;
  } finally {
    if (current === requestId) loading.value = false;
  }
}
async function confirm() {
  if (saving.value || loading.value || changed.value || !items.value.length) return;
  saving.value = true;
  try {
    const ids = items.value.map((row) => row.id);
    if (action.value === 'delete') await removePublisher(ids);
    else await changePublisherStatus(ids, action.value === 'enable');
    visible.value = false;
    ElMessage.success(labels[action.value] + '成功');
    emit('changed');
  } finally {
    saving.value = false;
  }
}
defineExpose({ open });
</script>
<style scoped>
.impact-table {
  margin-top: 16px;
}
.status-warning {
  color: var(--el-color-danger);
}
</style>
