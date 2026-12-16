<script setup lang="ts">
import {
  constraintTypes,
  nameHints,
  nameOptions,
  newCapability,
  smimeAlgorithms,
  subtreeKeys,
  type ExtensionSettings
} from '@/utils/ca/profile-extensions';

defineProps<{ type: string }>();
const settings = defineModel<ExtensionSettings>({ required: true });
const features = [
  { id: '2', label: '客户端证书 URL' },
  { id: '5', label: '状态请求（OCSP 装订）' },
  { id: '17', label: '状态请求 v2' }
];
</script>

<template>
  <el-form-item v-if="type === 'AuthorityInfoAccess'" label="访问地址">
    <el-checkbox v-model="settings.includeCaIssuers">CA 证书地址</el-checkbox>
    <el-checkbox v-model="settings.includeOcsp">OCSP 地址</el-checkbox>
    <div class="hint">实际地址取自签发 CA 的 URI 配置。</div>
  </el-form-item>
  <el-form-item v-else-if="type === 'TLSFeature'" label="TLS 功能">
    <el-select
      v-model="settings.features"
      aria-label="TLS 功能"
      multiple
      filterable
      allow-create
      default-first-option
      placeholder="选择功能或输入编号并回车"
    >
      <el-option v-for="item in features" :key="item.id" :label="item.id + ' · ' + item.label" :value="item.id" />
    </el-select>
  </el-form-item>
  <el-form-item v-else-if="type === 'SMIMECapabilities'" label="S/MIME 能力">
    <div v-for="(item, i) in settings.capabilities" :key="i" class="option-row">
      <el-select v-model="item.oid" filterable allow-create default-first-option aria-label="能力算法" placeholder="选择算法或输入 OID">
        <el-option v-for="algorithm in smimeAlgorithms" :key="algorithm.value" v-bind="algorithm" />
      </el-select>
      <el-select v-model="item.kind" aria-label="算法参数类型" @change="item.value = ''">
        <el-option label="无参数" value="none" />
        <el-option label="整数" value="integer" />
        <el-option label="二进制" value="binary" />
      </el-select>
      <el-input
        v-if="item.kind !== 'none'"
        v-model.trim="item.value"
        aria-label="算法参数"
        :placeholder="item.kind === 'integer' ? '非负整数' : 'Base64'"
      />
      <el-button link type="danger" @click="settings.capabilities?.splice(i, 1)">删除算法</el-button>
    </div>
    <el-button link type="primary" icon="Plus" @click="settings.capabilities?.push(newCapability())">添加算法</el-button>
  </el-form-item>
  <el-form-item v-else-if="type === 'IssuerAlternativeName'" label="颁发者名称">
    <div v-for="(name, i) in settings.names" :key="i" class="option-row">
      <el-select v-model="name.type" aria-label="颁发者名称类型" @change="name.value = ''">
        <el-option v-for="item in nameOptions" :key="item.value" v-bind="item" />
      </el-select>
      <el-input v-model.trim="name.value" aria-label="颁发者备用名称" :placeholder="nameHints[name.type]" />
      <el-button link type="danger" @click="settings.names?.splice(i, 1)">删除名称</el-button>
    </div>
    <el-button link type="primary" icon="Plus" @click="settings.names?.push({ type: 'DNSName', value: '' })">添加颁发者备用名称</el-button>
    <div v-if="!settings.names?.length" class="hint">留空时使用签发 CA 证书中的主体备用名称。</div>
  </el-form-item>
  <template v-else-if="type === 'NameConstraints'">
    <el-form-item v-for="key in subtreeKeys" :key="key" :label="key === 'permittedSubtrees' ? '允许范围' : '排除范围'">
      <div v-for="(entry, i) in settings[key]" :key="i" class="option-row">
        <el-select v-model="entry.type" aria-label="约束类型" @change="entry.value = ''">
          <el-option v-for="option in constraintTypes" :key="option.value" :label="option.label" :value="option.value" />
        </el-select>
        <el-input v-model.trim="entry.value" aria-label="约束范围" :placeholder="constraintTypes.find((item) => item.value === entry.type)?.hint" />
        <el-button link type="danger" @click="settings[key]?.splice(i, 1)">删除范围</el-button>
      </div>
      <el-button link type="primary" icon="Plus" @click="settings[key]?.push({ type: 'dnsName', value: '' })">{{
        key === 'permittedSubtrees' ? '添加允许范围' : '添加排除范围'
      }}</el-button>
    </el-form-item>
  </template>
</template>

<style scoped>
.option-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  width: 100%;
  gap: 8px;
  margin-bottom: 8px;
}
.option-row :is(.el-select, .el-input) {
  flex: 1 1 145px;
  min-width: 0;
}
.hint {
  width: 100%;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.6;
}
</style>
