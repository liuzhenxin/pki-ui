<template>
  <div>
    <el-dropdown trigger="click" @command="handleSetSize">
      <div class="size-icon--style" role="button" tabindex="0" aria-label="布局大小"
        @keydown.enter.prevent="($event.currentTarget as HTMLElement).click()"
        @keydown.space.prevent="($event.currentTarget as HTMLElement).click()">
        <svg-icon class-name="size-icon" icon-class="size" />
      </div>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item v-for="item of sizeOptions" :key="item.value" :disabled="size === item.value" :command="item.value">
            {{ item.label }}
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </div>
</template>

<script setup lang="ts">
import { useAppStore } from '@/store/modules/app';

type LayoutSize = 'large' | 'default' | 'small';
const props = defineProps<{ modelValue?: LayoutSize }>();
const emit = defineEmits<{ 'update:modelValue': [value: LayoutSize] }>();
const appStore = props.modelValue === undefined ? useAppStore() : undefined;
const size = computed(() => props.modelValue ?? appStore?.size);

const sizeOptions = ref([
  { label: '较大', value: 'large' },
  { label: '默认', value: 'default' },
  { label: '稍小', value: 'small' }
]);

const handleSetSize = (size: LayoutSize) => {
  if (appStore) appStore.setSize(size);
  else emit('update:modelValue', size);
};
</script>

<style lang="scss" scoped>
.size-icon--style {
  font-size: 18px;
  line-height: 50px;
  padding-right: 7px;
}
</style>
