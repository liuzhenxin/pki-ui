<template>
  <el-tooltip :content="text" placement="top" :trigger="['hover', 'click']">
    <button type="button" class="distribution-mode-help" aria-label="通知联动说明">
      <el-icon><QuestionFilled /></el-icon>
    </button>
  </el-tooltip>
</template>

<script setup lang="ts">
import { QuestionFilled } from '@element-plus/icons-vue';

defineProps<{ text: string }>();
</script>

<style scoped>
.distribution-mode-help {
  display: inline-flex;
  align-items: center;
  vertical-align: middle;
  margin-left: 6px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--el-text-color-secondary);
  font-size: 14px;
  cursor: help;
}
</style>
