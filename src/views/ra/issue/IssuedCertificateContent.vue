<template>
  <div class="issued-content">
    <div class="issued-content-heading">
      <label :for="contentId">证书内容</label>
      <el-button link type="primary" :aria-controls="contentId" :aria-expanded="expanded" @click="expanded = !expanded">
        {{ expanded ? '收起' : '展开全文' }}
      </el-button>
    </div>
    <textarea :id="contentId" :value="certificate ?? ''" :class="{ expanded }" readonly />
  </div>
</template>

<script setup lang="ts">
import { useId } from 'vue';

defineProps<{ certificate?: string }>();
const expanded = defineModel<boolean>('expanded', { required: true });
const contentId = useId();
</script>

<style scoped lang="scss">
.issued-content-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
  font-weight: 600;
}

textarea {
  display: block;
  box-sizing: border-box;
  width: 100%;
  height: 88px;
  padding: 8px 10px;
  resize: none;
  overflow: auto;
  overflow-wrap: anywhere;
  border: 1px solid var(--el-border-color-light);
  border-radius: 4px;
  background-color: #f7f9fc;
  color: #303133;
  font:
    12px/1.5 ui-monospace,
    Consolas,
    monospace;

  &.expanded {
    height: 240px;
  }
}
</style>
