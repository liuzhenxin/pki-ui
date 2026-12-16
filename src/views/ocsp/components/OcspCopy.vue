<template>
  <button type="button" class="copy-value" :title="'复制' + label + ' · ' + value" :aria-label="'复制' + label + ' ' + value" @click="copy">
    <span>{{ value }}</span
    ><el-icon><CopyDocument /></el-icon>
  </button>
</template>
<script setup lang="ts">
import { CopyDocument } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
const props = defineProps<{ value: string | number; label: string }>();
const copy = async () => {
  try {
    await navigator.clipboard.writeText(String(props.value));
    ElMessage.success(props.label + '已复制');
  } catch {
    ElMessage.warning('无法访问剪贴板，请手动复制');
  }
};
</script>
<style scoped>
.copy-value {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  border: 0;
  background: transparent;
  color: var(--el-text-color-regular);
  padding: 2px 0;
  cursor: pointer;
  font:
    12px/1.6 ui-monospace,
    monospace;
  vertical-align: middle;
  user-select: text;
}
.copy-value span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.copy-value:hover,
.copy-value:focus-visible {
  color: var(--el-color-primary);
}
</style>
