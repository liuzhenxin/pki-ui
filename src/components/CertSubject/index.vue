<template>
  <div class="cert-subject-container">
    <template v-for="(item, index) in modelValue" :key="item.type + index">
      <!-- Handle standard single values -->
      <el-form-item
        :label="manageOccurrences && occurrenceIndex(index) > 0 ? '' : getFieldMeta(item.type).label"
        :prop="propPrefix ? `${propPrefix}.${index}.value` : `${index}.value`"
        :rules="getRules(item)"
      >
        <div class="subject-value" :class="{ 'subject-value-row': manageOccurrences }">
          <template v-if="getFieldMeta(item.type).isSelect && !expressionValues && item.fixedValue === undefined">
            <el-select v-if="item.type === 'country'" v-model="item.value" placeholder="请选择国家" style="width: 100%" clearable>
              <el-option label="中国 (CN)" value="CN" />
              <el-option label="中国香港 (HK)" value="HK" />
              <el-option label="中国澳门 (MO)" value="MO" />
              <el-option label="中国台湾 (TW)" value="TW" />
            </el-select>
          </template>
          <template v-else>
            <el-input v-model="item.value" :placeholder="expressionValues ? '请输入固定值或员工变量' : `请输入${getFieldMeta(item.type).label}`" :readonly="item.fixedValue !== undefined" :clearable="item.fixedValue === undefined" />
          </template>
          <el-button v-if="canRemove(item, index)" link type="danger" icon="Delete" :aria-label="'移除' + getFieldMeta(item.type).label" @click="removeOccurrence(index)" />
        </div>
      </el-form-item>
      <el-form-item v-if="canAdd(item, index)">
        <el-button type="primary" link icon="Plus" @click="addOccurrence(item, index)">添加{{ getFieldMeta(item.type).label }}</el-button>
      </el-form-item>
    </template>
  </div>
</template>

<script lang="ts">
export interface SubjectItem {
  type: string;
  minOccurs?: number;
  maxOccurs?: number;
  value?: string;
  regex?: string;
  minimumCount?: number;
  fixedValue?: string;
  originalType?: string | { oid?: string; description?: string; name?: string };
  sourceIndex?: number;
}

// Map x509 component types to corresponding short codes and translations
export const typeMapping: Record<string, { label: string; key: string; isSelect?: boolean }> = {
  '1.3.6.1.4.1.311.60.2.1.1': { label: '注册城市', key: '1.3.6.1.4.1.311.60.2.1.1' },
  '1.3.6.1.4.1.311.60.2.1.2': { label: '注册省份', key: '1.3.6.1.4.1.311.60.2.1.2' },
  country: { label: '国家(C)', key: 'C', isSelect: true },
  organization: { label: '组织(O)', key: 'O' },
  organizationalUnit: { label: '组织单位(OU)', key: 'OU' },
  commonName: { label: '通用名称(CN)', key: 'CN' },
  serialNumber: { label: '序列号(SN)', key: 'serialNumber' },
  locality: { label: '城市/地区(L)', key: 'L' },
  stateOrProvince: { label: '省份(ST)', key: 'ST' },
  emailAddress: { label: '邮箱(E)', key: 'E' },
  domainComponent: { label: '域名组件(DC)', key: 'DC' },
  userId: { label: '用户ID(UID)', key: 'UID' },
  title: { label: '头衔(T)', key: 'T' },
  surname: { label: '姓氏(SN)', key: 'surname' },
  givenName: { label: '名字(GN)', key: 'givenName' }
};

// Common Regex Patterns
const FQDN_REGEX = /^(?!:\/\/)([a-zA-Z0-9-_]+\.)*[a-zA-Z0-9][a-zA-Z0-9-_]+\.[a-zA-Z]{2,11}?$/;
const IPV4_REGEX = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const IPV6_REGEX = /^(?:[0-9a-fA-F]{1,4}:){2,7}[0-9a-fA-F]{0,4}$/;
const URI_REGEX = /^[a-zA-Z][a-zA-Z0-9+.-]*:[^\s]+$/;

// Sort weights from smallest scope to largest scope (从小到大)
const orderWeights: Record<string, number> = {
  commonName: 1,
  serialNumber: 2,
  givenName: 3,
  surname: 4,
  title: 5,
  userId: 6,
  emailAddress: 7,
  organizationalUnit: 8,
  organization: 9,
  locality: 10,
  stateOrProvince: 11,
  domainComponent: 12,
  country: 13
};

// Sorts subject items based on the predefined weights
export const sortSubjectItems = (items: SubjectItem[]) => {
  return items.sort((a, b) => {
    const wA = orderWeights[a.type] || 99;
    const wB = orderWeights[b.type] || 99;
    return wA - wB; // Smaller weight comes first (CN -> OU -> O -> C)
  });
};
</script>

<script setup lang="ts">
const props = defineProps<{
  modelValue: Array<SubjectItem>;
  propPrefix?: string;
  manageOccurrences?: boolean;
  expressionValues?: boolean;
}>();

const emit = defineEmits<{ 'update:modelValue': [items: SubjectItem[]] }>();

function occurrenceIndex(index: number) {
  return props.modelValue.slice(0, index).filter((item) => item.type === props.modelValue[index].type).length;
}

function countOccurrences(item: SubjectItem) {
  return props.modelValue.filter((row) => row.type === item.type).length;
}

function canAdd(item: SubjectItem, index: number) {
  return props.manageOccurrences && item.fixedValue === undefined && countOccurrences(item) < (item.maxOccurs ?? 1)
    && !props.modelValue.slice(index + 1).some((row) => row.type === item.type);
}

function canRemove(item: SubjectItem, index: number) {
  const min = item.minimumCount ?? 1;
  return props.manageOccurrences && item.fixedValue === undefined && occurrenceIndex(index) >= min
    && countOccurrences(item) > Math.max(1, min);
}

function addOccurrence(item: SubjectItem, index: number) {
  if (!canAdd(item, index)) return;
  const items = [...props.modelValue];
  items.splice(index + 1, 0, { ...item, value: '', minOccurs: 0, sourceIndex: undefined });
  emit('update:modelValue', items);
}

function removeOccurrence(index: number) {
  const item = props.modelValue[index];
  if (item && canRemove(item, index)) emit('update:modelValue', props.modelValue.filter((_, position) => index !== position));
}

const getFieldMeta = (type: string) => typeMapping[type] || { label: type, key: type.toUpperCase() };

const getRules = (item: SubjectItem) => {
  const rules: any[] = [];
  const meta = getFieldMeta(item.type);

  // 1. Required validation
  const isRequired = item.minOccurs === undefined || item.minOccurs > 0;
  if (isRequired) {
    rules.push({
      required: true,
      message: `请填写${meta.label}`,
      trigger: meta.isSelect ? 'change' : 'blur'
    });
  }

  // 2. Regex validation
  if (item.regex && !props.expressionValues) {
    if (item.regex === ':FQDN') {
      rules.push({
        pattern: FQDN_REGEX,
        message: `${meta.label}格式不正确，应为 FQDN (如: example.com)`,
        trigger: 'blur'
      });
    } else if (item.regex === ':EMAIL') {
      rules.push({
        type: 'email',
        message: `${meta.label}格式不正确 (如: user@example.com)`,
        trigger: 'blur'
      });
    } else if (item.regex === ':IP') {
      rules.push({
        validator: (_rule: unknown, value: string, callback: (error?: Error) => void) => {
          if (!value || IPV4_REGEX.test(value) || IPV6_REGEX.test(value)) callback();
          else callback(new Error(`${meta.label}格式不正确，应为 IPv4 或 IPv6 地址`));
        },
        trigger: 'blur'
      });
    } else if (item.regex === ':URI') {
      rules.push({
        pattern: URI_REGEX,
        message: `${meta.label}格式不正确 (如: https://example.com)`,
        trigger: 'blur'
      });
    } else {
      // Handle standard regex strings from profile
      try {
        // If the regex starts and ends with /, treat it as a literal regex
        const pattern = item.regex.startsWith('/') && item.regex.endsWith('/') ? new RegExp(item.regex.slice(1, -1)) : new RegExp(item.regex);

        rules.push({
          pattern: pattern,
          message: `${meta.label}格式不正确 (需符合正则: ${item.regex})`,
          trigger: 'blur'
        });
      } catch (e) {
        console.warn(`Invalid regex pattern: ${item.regex}`, e);
      }
    }
  }

  return rules;
};
</script>

<style scoped>
.cert-subject-container {
  width: 100%;
}
.subject-value { display: contents; }
.subject-value-row {
  display: flex;
  gap: 8px;
  width: 100%;
}
</style>
