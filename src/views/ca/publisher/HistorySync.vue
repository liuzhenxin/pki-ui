<template>
  <el-dialog v-model="visible" :title="'历史同步 · ' + publisher?.name" width="min(620px, 96vw)" append-to-body>
    <el-form label-width="115px" :disabled="busy">
      <el-form-item label="根 CA">
        <el-select v-model="rootId" clearable placeholder="全部关联的根 CA">
          <el-option v-for="id in publisher?.rootIds" :key="id" :label="rootName(id)" :value="id" />
        </el-select>
      </el-form-item>
      <el-alert v-if="mirror" type="info" title="专用表会重新同步该 CA 的全部证书，完成前 OCSP 将返回 TRY_LATER。" :closable="false" />
      <el-form-item v-else label="证书生效时间">
        <el-date-picker
          v-model="range"
          type="datetimerange"
          start-placeholder="不限开始时间"
          end-placeholder="不限结束时间"
          :default-time="dayBounds"
        />
      </el-form-item>
      <el-form-item v-if="!mirror" label="补发方式">
        <el-checkbox v-model="onlyMissing">跳过队列中已有成功记录的证书</el-checkbox>
      </el-form-item>
    </el-form>
    <p>按该发布者已保存的证书范围和历史策略分批入队。投递结果请查看发布队列。</p>
    <el-table :data="progress" empty-text="暂无历史同步任务" max-height="240">
      <el-table-column label="根 CA"
        ><template #default="{ row }">{{ rootName(row.rootId) }}</template></el-table-column
      >
      <el-table-column label="最近一次扫描"
        ><template #default="{ row }">{{ statusText[row.status] }}</template></el-table-column
      >
      <el-table-column label="已入队" prop="enqueuedCount" width="100" />
    </el-table>
    <template #footer>
      <el-button :disabled="busy" @click="refresh">刷新进度</el-button>
      <el-button v-if="progress.some((p) => p.status === 'RUNNING')" :disabled="busy" @click="cancel">停止后续入队</el-button>
      <el-button
        type="primary"
        :loading="busy"
        :disabled="progress.some((p) => p.status === 'RUNNING' && (!rootId || String(rootId) === String(p.rootId)))"
        @click="start"
        >开始同步</el-button
      >
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import { ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { cancelHistorySync, getHistoryProgress, startHistorySync, type HistoryProgress } from '@/api/ca/publisher';
import type { PublisherCO } from '@/api/ca/publisher/types';

defineProps<{ rootName: (id: string | number) => string }>();
const visible = ref(false);
const publisher = ref<PublisherCO>();
const progress = ref<HistoryProgress[]>([]);
const rootId = ref<string | number>();
const range = ref<Date[]>();
const dayBounds = [new Date(2000, 0, 1), new Date(2000, 0, 1, 23, 59, 59, 999)] as [Date, Date];
const mirror = ref(false);
const onlyMissing = ref(true);
const busy = ref(false);
const statusText: Record<string, string> = { RUNNING: '扫描中', COMPLETED: '扫描完成', CANCELLED: '已停止' };

async function refresh() {
  const id = publisher.value?.id;
  if (!id) return;
  const response = await getHistoryProgress(id);
  if (publisher.value?.id === id) progress.value = response.data || [];
}
function open(row: PublisherCO) {
  publisher.value = row;
  progress.value = [];
  rootId.value = undefined;
  range.value = undefined;
  try {
    mirror.value = row.type === 'DATABASE' && JSON.parse(row.conf || '{}').tableTemplate === 'OCSP';
  } catch {
    mirror.value = false;
  }
  onlyMissing.value = !mirror.value;
  visible.value = true;
  refresh();
}
async function start() {
  if (!publisher.value) return;
  busy.value = true;
  try {
    await startHistorySync({
      publisherId: publisher.value.id,
      rootId: rootId.value || undefined,
      fromMillis: range.value?.[0]?.getTime(),
      toMillis: range.value?.[1]?.getTime(),
      onlyMissing: onlyMissing.value
    });
    ElMessage.success('历史同步任务已提交');
    await refresh();
  } finally {
    busy.value = false;
  }
}
async function cancel() {
  if (!publisher.value) return;
  await ElMessageBox.confirm('停止此发布者所有根 CA 的历史扫描？已入队的证书仍会投递。', '停止历史同步');
  busy.value = true;
  try {
    await cancelHistorySync(publisher.value.id);
    await refresh();
  } finally {
    busy.value = false;
  }
}
defineExpose({ open });
</script>
