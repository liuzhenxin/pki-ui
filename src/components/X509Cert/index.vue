<template>
  <div class="cert-container openssl-style">
    <div class="cert-details">
      <pre><code>{{ certText }}</code></pre>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { formatCertificate } from './formatCertificate';

const props = defineProps({
  certPem: {
    type: String,
    default: ''
  }
});

const certText = computed(() => (props.certPem ? formatCertificate(props.certPem) : ''));
</script>

<style scoped lang="scss">
.cert-container.openssl-style {
  padding: 15px;
  background-color: #f2f5fa;
  border-radius: 4px;
}

.cert-details {
  background-color: transparent;
  width: 100%;

  pre {
    margin: 0;
    white-space: pre-wrap;
    word-break: break-all;
    font-family: Consolas, Monaco, monospace;
    font-size: 13px;
    line-height: 1.5;
    color: #333;
  }
}
</style>
