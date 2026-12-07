<template>
  <div class="app-container ra-cert-issue-page">
    <div v-show="showSearch" class="query-panel">
      <el-form ref="queryFormRef" :model="queryParams" :inline="true" label-width="72px" class="query-form">
        <el-form-item label="业务类型" prop="businessType">
          <el-select v-model="queryParams.businessType" clearable placeholder="全部业务类型" class="business-type-select">
            <el-option v-for="item in businessTypeOptions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="关键字" prop="keyword">
          <el-input v-model="queryParams.keyword" clearable placeholder="序列号、主题或证书模版" class="keyword-input" @keyup.enter="handleQuery" />
        </el-form-item>
        <el-form-item label="用户信息" prop="userInfo">
          <el-input v-model="queryParams.userInfo" clearable placeholder="用户名、域账号或部门" class="keyword-input" @keyup.enter="handleQuery" />
        </el-form-item>
        <el-form-item class="query-actions">
          <el-button type="primary" icon="Search" @click="handleQuery">搜索</el-button>
          <el-button icon="RefreshLeft" @click="resetQuery">重置</el-button>
        </el-form-item>
      </el-form>
    </div>

    <div class="list-toolbar">
      <div class="list-heading">
        <span class="list-title">待签发申请</span>
        <el-tag type="info" effect="plain" round>{{ total }}</el-tag>
      </div>
      <div class="toolbar-actions">
        <right-toolbar v-model:showSearch="showSearch" @queryTable="getList" />
      </div>
    </div>

    <el-table v-loading="loading" :data="rows" border stripe class="issue-table" empty-text="暂无待签发申请">
      <el-table-column label="业务编号" prop="businessId" width="120" align="center" />
      <el-table-column label="业务类型" prop="businessTypeName" width="160" align="center">
        <template #default="{ row }">
          <div class="business-type-cell">
            <span>{{ row.businessTypeName }}</span>
            <el-tag v-if="row.businessType === 'cert_update'" size="small" type="warning" effect="plain">换密钥</el-tag>
            <el-tag v-if="updateKindTag(row)" size="small" effect="plain">{{ updateKindTag(row) }}</el-tag>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="申请用户" prop="userName" min-width="140" show-overflow-tooltip>
        <template #default="{ row }">{{ row.userName || '-' }}</template>
      </el-table-column>
      <el-table-column label="所属部门" prop="deptName" min-width="140" show-overflow-tooltip />
      <el-table-column label="原证书序列号" prop="serialNumber" min-width="170" show-overflow-tooltip />
      <el-table-column label="证书主题" prop="subject" min-width="220" :formatter="formatCertificateSubjectColumn" show-overflow-tooltip />
      <el-table-column label="证书模板" prop="profileName" min-width="150" show-overflow-tooltip />
      <el-table-column label="申请原因" prop="reason" min-width="160" show-overflow-tooltip />
      <el-table-column label="审核完成时间" prop="submitTime" width="170" align="center">
        <template #default="{ row }">
          <span>{{ parseTime(row.submitTime) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="100" align="center">
        <template #default="{ row }">
          <el-tag type="warning">{{ row.issueStatusName || (isExecuteType(row.businessType) ? '待执行' : '待签发') }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" align="center" width="130" fixed="right">
        <template #default="{ row }">
          <CertRowAction :label="isReissueRevocationPending(row) ? '继续吊销旧证' : isExecuteType(row.businessType) ? '执行' : '签发'"
            :icon="isExecuteType(row.businessType) ? 'VideoPlay' : 'Stamp'" @click="handleIssue(row)" />
          <CertRowAction label="查看详情" icon="View" @click="handleDetail(row)" />
          <CertRowAction v-if="row.businessType === 'cert_apply'" label="删除申请" icon="Delete" type="danger" @click="handleDelete(row)" />
          <CertRowAction
            v-else-if="canCancelOperation(row)"
            label="取消申请"
            icon="Delete"
            type="danger"
            @click="handleDelete(row)"
          />
        </template>
      </el-table-column>
    </el-table>

    <pagination v-show="total > 0" :total="total" v-model:page="queryParams.pageNum" v-model:limit="queryParams.pageSize" :auto-scroll="false" @pagination="getList" />

    <el-dialog
      v-model="issueOpen"
      :title="isCertUpdate ? '执行证书更新（换密钥）' : '证书签发'"
      width="1180px"
      append-to-body
      top="3vh"
      class="cert-issue-dialog"
      @close="closeIssueDialog"
    >
      <el-alert
        v-if="isCertUpdate"
        class="issue-step-alert"
        title="使用本次提供的新 CSR 或新密钥签发。CA 确认原证书后，会在更新完成时吊销旧证书。"
        type="warning"
        show-icon
        :closable="false"
      />
      <el-alert v-if="issueStep" class="issue-step-alert" :title="issueStep" type="info" show-icon :closable="false" />
      <el-form ref="issueFormRef" :model="issueForm" :rules="rules" label-width="108px" class="issue-form">
        <div class="issue-top-grid">
          <el-form-item class="issue-type-item" :label="isRsaKmcEncryption ? '分发方式' : 'CSR来源'" prop="issueType">
            <el-segmented v-model="issueForm.issueType" :options="issueTypeOptions" @change="handleIssueTypeChange" />
          </el-form-item>
          <el-form-item label="根证书">
            <el-input :model-value="current.rootName || current.rootId || '-'" disabled />
          </el-form-item>
          <el-form-item label="证书模板">
            <el-input :model-value="current.profileName || '-'" disabled />
          </el-form-item>
        </div>

        <div class="issue-content-grid">
          <aside class="issue-summary-pane">
            <div class="form-section summary-section">
              <div class="section-title">
                <span>申请摘要</span>
                <el-tag type="warning" effect="plain">{{ current.issueStatusName || '待签发' }}</el-tag>
              </div>
              <el-descriptions :column="1" border size="small" class="issue-descriptions">
                <el-descriptions-item label="申请用户">{{ current.userName || '-' }}</el-descriptions-item>
                <el-descriptions-item label="域账号">{{ current.domainAccount || '-' }}</el-descriptions-item>
                <el-descriptions-item label="所属部门">{{ current.deptName || '-' }}</el-descriptions-item>
                <el-descriptions-item label="业务类型">{{ current.businessTypeName || '-' }}</el-descriptions-item>
                <el-descriptions-item label="业务编号">{{ current.businessId || '-' }}</el-descriptions-item>
                <el-descriptions-item label="原证书序列号">{{ current.serialNumber || '-' }}</el-descriptions-item>
                <el-descriptions-item label="申请原因">{{ current.reason || '-' }}</el-descriptions-item>
              </el-descriptions>
            </div>
          </aside>

          <div class="issue-params-pane">
            <div class="form-section params-section">
              <div class="section-title">签发参数</div>
              <el-alert v-if="dualCertInfo?.certMode === 'dual' && isPostQuantumDual" class="dual-cert-alert" type="info" :closable="false" show-icon>
                <template #title>
                  抗量子双证书{{ dualIssueVerb }}：ML-DSA 签名密钥由客户端生成并提交 CSR；ML-KEM 加密私钥由 KMC 永久托管，不支持 USBKey
                </template>
              </el-alert>
              <el-alert
                v-else-if="dualCertInfo?.certMode === 'dual' && supportsDualRoot"
                class="dual-cert-alert"
                type="success"
                :closable="false"
                show-icon
              >
                <template #title>
                  双证书{{ dualIssueVerb }}：签名模板「{{ dualCertInfo.signProfileName }}」+ 加密模板「{{ dualCertInfo.encryptProfileName }}」 —
                  签名侧提交新 CSR，{{ dualEncHint }}
                </template>
              </el-alert>
              <el-alert
                v-if="dualCertInfo?.certMode === 'dual' && !supportsDualRoot"
                class="dual-cert-alert"
                type="error"
                :closable="false"
                show-icon
              >
                <template #title>双证书{{ dualIssueVerb }}异常：当前根证书算法不支持双证书。</template>
              </el-alert>
              <el-alert v-else-if="isRsaKmcEncryption" class="dual-cert-alert" type="success" :closable="false" show-icon>
                <template #title>{{
                  isCertUpdate
                    ? 'RSA 加密证书由 KMC 换钥，无需提交 CSR。新证书可写入 USB Key 或导出到文件。'
                    : 'RSA 加密单证：密钥由 KMC 生成，无需提交 CSR。证书可写入 USB Key 或导出到文件。'
                }}</template>
              </el-alert>
              <el-form-item v-if="isRsaKmcEncryption && !isCertUpdate" label="密钥长度">
                <el-radio-group v-model="issueForm.kmcKeySize">
                  <el-radio-button v-for="size in kmcKeySizes" :key="size" :value="size">RSA {{ size }}</el-radio-button>
                </el-radio-group>
              </el-form-item>
              <div v-if="showIssueValidity" class="issue-info-grid issue-validity-grid">
                <el-form-item label="生效时间">
                  <el-date-picker
                    v-model="issueForm.notBefore"
                    type="datetime"
                    placeholder="留空为签发时生效"
                    :disabled-date="disablePastIssueDate"
                    @change="applyDefaultIssueDuration()"
                  />
                </el-form-item>
                <el-form-item label="有效期" class="issue-validity-field" :error="issueValidityPreview.error">
                  <div class="issue-validity-input">
                    <el-input-number v-model="issueForm.validityAmount" :min="1" :controls="false" placeholder="按模板默认" @change="customIssueDuration = true" />
                    <el-select v-model="issueForm.validityUnit" aria-label="有效期单位" @change="customIssueDuration = true">
                      <el-option v-for="unit in issueValidityUnits" :key="unit.value" :value="unit.value" :label="unit.label" />
                    </el-select>
                  </div>
                </el-form-item>
                <el-form-item label="模版上限" class="issue-validity-limit">
                  <span>{{ issueValidityLimits.map(formatProfileValidity).join(' / ') }}</span>
                </el-form-item>
                <el-form-item v-if="current.issuerNotAfter" label="签发 CA 到期">
                  <span>{{ parseTime(new Date(current.issuerNotAfter)) }}</span>
                </el-form-item>
                <el-form-item v-if="issueValidityPreview.expiry" label="到期时间">
                  <span>{{ issueValidityPreview.expiry.toLocaleString('zh-CN', { hour12: false }) }}</span>
                </el-form-item>
              </div>
              <el-form-item v-if="issueForm.issueType === 'csr'" label="CSR" prop="csr" class="csr-form-item">
                <el-input v-model="issueForm.csr" type="textarea" :rows="8" placeholder="请输入证书请求CSR" />
              </el-form-item>
              <template v-if="issueForm.issueType === 'usb_key'">
                <el-alert class="usb-key-tip" type="info" show-icon :closable="false" title="请确认 USB Key 已插入，应用已创建，User PIN 正确。" />
                <div class="issue-info-grid">
                  <el-form-item label="设备提供商" prop="provider">
                    <div class="issue-device-row">
                      <el-select v-model="issueForm.provider" placeholder="请选择或刷新" style="flex: 1" @change="onCertProviderChange">
                        <el-option v-for="item in certProviders" :key="item" :label="item" :value="item" />
                      </el-select>
                      <el-button icon="Refresh" circle @click="refreshCertProviders" />
                    </div>
                  </el-form-item>
                  <el-form-item label="设备列表" prop="device">
                    <el-select v-model="issueForm.device" placeholder="请选择设备" @change="onCertDeviceChange">
                      <el-option v-for="item in certDevices" :key="item" :label="item" :value="item" />
                    </el-select>
                  </el-form-item>
                  <el-form-item label="应用" prop="appName">
                    <el-select v-model="issueForm.appName" placeholder="请选择应用">
                      <el-option v-for="item in certApps" :key="item" :label="item" :value="item" />
                    </el-select>
                  </el-form-item>
                  <el-form-item label="容器名" prop="containerName">
                    <el-input
                      v-model="issueForm.containerName"
                      :placeholder="isCertUpdate ? '请输入新容器名，禁止使用原容器' : '请输入或使用自动生成的容器名'"
                    />
                  </el-form-item>
                  <el-form-item label="User PIN" prop="pin">
                    <el-input v-model="issueForm.pin" type="password" show-password placeholder="请输入 USBKey User PIN" />
                  </el-form-item>
                </div>
              </template>
              <template v-else-if="issueForm.issueType === 'file'">
                <div class="issue-info-grid compact">
                  <el-form-item label="文件格式" prop="fileFormat">
                    <el-radio-group v-model="issueForm.fileFormat">
                      <el-radio-button value="PKCS12">PKCS12</el-radio-button>
                    </el-radio-group>
                  </el-form-item>
                  <el-form-item label="文件密码" prop="filePassword">
                    <el-input v-model="issueForm.filePassword" type="password" show-password placeholder="请输入 P12 文件密码" />
                  </el-form-item>
                </div>
              </template>

              <div v-if="!isCertUpdate" class="issue-extension-section">
                <div class="section-subtitle">证书主题</div>
                <template v-if="issueForm.issueType !== 'csr'">
                  <div v-if="issueForm.subjectItems.length > 0" class="subject-scroll-area">
                    <CertSubject v-model="issueForm.subjectItems" propPrefix="subjectItems" />
                  </div>
                  <el-form-item v-else label="证书主题" prop="subject">
                    <el-input v-model="issueForm.subject" clearable placeholder="请输入证书主题，例如：CN=user,O=org,C=CN" />
                  </el-form-item>
                </template>
                <el-descriptions v-else :column="1" border size="small" class="issue-descriptions">
                  <el-descriptions-item label="证书主题">{{ formatCertificateSubject(csrSubject) }}</el-descriptions-item>
                </el-descriptions>
              </div>

              <div v-if="!isCertUpdate" class="issue-extension-section">
                <div class="section-subtitle">扩展信息</div>
                <div v-if="issueForm.extensionItems.length > 0" class="extension-scroll-area">
                  <div v-for="(ext, extIndex) in issueForm.extensionItems" :key="ext.key" class="issue-extension-item">
                    <div class="issue-extension-title">
                      <span>{{ ext.label }}</span>
                      <el-tag v-if="ext.required" type="danger" size="small" effect="plain">必填</el-tag>
                      <el-tag v-else type="info" size="small" effect="plain">可选</el-tag>
                    </div>
                    <template v-if="ext.kind === 'subjectAlternativeName'">
                      <div v-for="(name, nameIndex) in ext.names" :key="`${ext.key}-${nameIndex}`" class="san-row">
                        <el-select v-model="name.type" placeholder="类型" class="san-type-select">
                          <el-option v-for="mode in ext.modes" :key="mode" :label="getSanModeLabel(mode)" :value="mode" />
                        </el-select>
                        <el-input v-model="name.value" :placeholder="getSanPlaceholder(name.type)" />
                        <el-button icon="Delete" circle :disabled="ext.names.length <= 1" @click="removeSanName(extIndex, nameIndex)" />
                      </div>
                      <el-button type="primary" link icon="Plus" @click="addSanName(extIndex)">添加备用名称</el-button>
                    </template>
                    <template v-else-if="ext.kind === 'keyUsage'">
                      <el-checkbox-group v-model="ext.usages" class="key-usage-checkbox-group">
                        <el-checkbox
                          v-for="usage in keyUsageOptions.filter((item) => ext.allowedUsages.includes(item.value))"
                          :key="usage.value"
                          :value="usage.value"
                          :disabled="ext.requiredUsages.includes(usage.value)"
                        >
                          {{ usage.label }}{{ ext.requiredUsages.includes(usage.value) ? '（模板必选）' : '' }}
                        </el-checkbox>
                      </el-checkbox-group>
                    </template>
                    <template v-else-if="ext.kind === 'extendedKeyUsage'">
                      <el-checkbox-group v-model="ext.usages" class="key-usage-checkbox-group">
                        <el-checkbox
                          v-for="usage in extendedKeyUsageOptions.filter((item) => ext.allowedUsages.includes(item.value))"
                          :key="usage.value"
                          :value="usage.value"
                          :disabled="ext.requiredUsages.includes(usage.value)"
                        >
                          {{ usage.label }}{{ ext.requiredUsages.includes(usage.value) ? '（模板必选）' : '' }}
                        </el-checkbox>
                      </el-checkbox-group>
                    </template>
                    <template v-else>
                      <el-input v-model="ext.value" type="textarea" :rows="3" :placeholder="`请输入 ${ext.label} 的 JSON 或文本值`" />
                    </template>
                  </div>
                </div>
                <el-empty v-else description="无扩展信息" :image-size="64" />
              </div>
            </div>
          </div>
        </div>
      </el-form>
      <template #footer>
        <div class="dialog-footer">
          <el-button @click="issueOpen = false">取消</el-button>
          <el-button type="primary" icon="Stamp" :loading="submitLoading" @click="submitIssue">{{
            isCertUpdate ? '确认更新' : '确认签发'
          }}</el-button>
        </div>
      </template>
    </el-dialog>

    <el-dialog v-model="renewalOpen" title="执行证书续期" width="860px" append-to-body class="renewal-dialog">
      <el-alert title="续期保留原密钥、公钥、主体、扩展和序列号，仅更新有效期。" type="info" show-icon :closable="false" />
      <el-descriptions :column="2" border class="mt-4">
        <el-descriptions-item label="原证书序列号">{{ current.serialNumber || '-' }}</el-descriptions-item>
        <el-descriptions-item label="证书类型">{{ renewalTargets.length > 1 ? '双证书' : '单证书' }}</el-descriptions-item>
        <el-descriptions-item label="新生效时间">{{ renewalConf.notBefore || '保持原生效时间' }}</el-descriptions-item>
        <el-descriptions-item label="新失效时间">{{ renewalConf.notAfter || '-' }}</el-descriptions-item>
      </el-descriptions>

      <div class="renewal-storage-heading">
        <span>原存储方式</span>
        <el-button v-if="hasRenewalUsbTarget" icon="Refresh" :loading="renewalCheckLoading" @click="checkRenewalStorage(false)">
          检测原存储介质
        </el-button>
      </div>
      <div class="renewal-target-list">
        <div v-for="(target, index) in renewalTargets" :key="target.certId || target.serialNumber || index" class="renewal-target">
          <div class="renewal-target-title">
            <span>{{ target.role === 'PAIRED' ? '配对证书' : '主证书' }} · {{ target.serialNumber || '-' }}</span>
            <el-tag :type="renewalTargetReady(target) ? 'success' : 'danger'" effect="plain">
              {{ renewalTargetReady(target) ? '条件满足' : '条件不满足' }}
            </el-tag>
          </div>
          <el-descriptions :column="2" border size="small">
            <el-descriptions-item label="存储方式">{{ storageTypeName(target.storageType) }}</el-descriptions-item>
            <el-descriptions-item label="密钥来源">{{ keySourceName(target.keySource) }}</el-descriptions-item>
            <el-descriptions-item v-if="target.storageType === 'USB_KEY'" label="设备提供商">
              {{ target.storageInfo?.provider || '-' }}
            </el-descriptions-item>
            <el-descriptions-item v-if="target.storageType === 'USB_KEY'" label="设备">
              {{ target.storageInfo?.device || '-' }}
            </el-descriptions-item>
            <el-descriptions-item v-if="target.storageType === 'USB_KEY'" label="应用">
              {{ target.storageInfo?.application || '-' }}
            </el-descriptions-item>
            <el-descriptions-item v-if="target.storageType === 'USB_KEY'" label="原容器">
              {{ target.storageInfo?.container || '-' }}
            </el-descriptions-item>
            <el-descriptions-item v-if="target.storageType === 'RA'" label="托管私钥">
              {{ target.hasManagedPrivateKey ? '已保存' : '缺失' }}
            </el-descriptions-item>
            <el-descriptions-item label="校验说明" :span="2">
              {{ renewalTargetMessage(target) }}
            </el-descriptions-item>
          </el-descriptions>
        </div>
      </div>

      <template v-if="hasRenewalUsbTarget">
        <div class="renewal-storage-heading">
          <span>续期证书签发与写入位置</span>
          <el-tag type="primary" effect="plain">USBKey</el-tag>
        </div>
        <div class="renewal-target-list">
          <div
            v-for="(target, index) in renewalUsbTargets"
            :key="`renewed-${target.certId || target.serialNumber || index}`"
            class="renewal-target renewal-write-target"
          >
            <div class="renewal-target-title">
              <span>{{ renewalTargetName(target) }}</span>
              <el-tag type="info" effect="plain">写回原容器</el-tag>
            </div>
            <el-descriptions :column="2" border size="small">
              <el-descriptions-item label="续期证书存储">USBKey</el-descriptions-item>
              <el-descriptions-item label="密钥处理">保留原容器私钥</el-descriptions-item>
              <el-descriptions-item label="设备提供商">{{ target.storageInfo?.provider || '-' }}</el-descriptions-item>
              <el-descriptions-item label="设备">{{ target.storageInfo?.device || '-' }}</el-descriptions-item>
              <el-descriptions-item label="应用">{{ target.storageInfo?.application || '-' }}</el-descriptions-item>
              <el-descriptions-item label="目标容器">{{ target.storageInfo?.container || '-' }}</el-descriptions-item>
              <el-descriptions-item label="写入规则" :span="2">CA 签发成功后，将续期证书写入该原容器，不生成新密钥。</el-descriptions-item>
            </el-descriptions>
          </div>
        </div>
      </template>

      <template v-if="hasRenewalRaTarget">
        <div class="renewal-storage-heading">
          <span>续期证书托管与下载</span>
          <el-tag type="success" effect="plain">RA 私钥托管</el-tag>
        </div>
        <div class="renewal-target-list">
          <div
            v-for="(target, index) in renewalRaTargets"
            :key="`renewed-ra-${target.certId || target.serialNumber || index}`"
            class="renewal-target renewal-ra-target"
          >
            <div class="renewal-target-title">
              <span>{{ renewalTargetName(target) }}</span>
              <el-tag type="info" effect="plain">下载 PKCS#12</el-tag>
            </div>
            <el-descriptions :column="2" border size="small">
              <el-descriptions-item label="续期证书存储">RA 托管</el-descriptions-item>
              <el-descriptions-item label="密钥处理">保留原托管私钥</el-descriptions-item>
              <el-descriptions-item label="托管状态">{{ target.hasManagedPrivateKey ? '私钥可用' : '私钥缺失' }}</el-descriptions-item>
              <el-descriptions-item label="下载格式">PKCS#12（.p12）</el-descriptions-item>
            </el-descriptions>
          </div>
        </div>
      </template>

      <el-alert
        class="mt-4"
        :title="renewalReadyMessage"
        :type="renewalCanSubmit ? 'success' : renewalStaticReady ? 'warning' : 'error'"
        show-icon
        :closable="false"
      />
      <el-alert v-if="renewalStep" class="mt-4" :title="renewalStep" type="info" show-icon :closable="false" />
      <el-form v-if="hasRenewalUsbTarget" label-width="100px" class="mt-4">
        <el-form-item label="User PIN" required>
          <el-input v-model="renewalPin" type="password" show-password placeholder="请输入原 USBKey User PIN" />
        </el-form-item>
      </el-form>
      <el-form v-if="hasRenewalRaTarget" label-width="112px" class="mt-4">
        <el-form-item label="导出口令" required :error="renewalPkcs12PasswordError">
          <el-input
            v-model="renewalPkcs12Password"
            type="password"
            show-password
            autocomplete="new-password"
            placeholder="请设置至少 8 个字符的 PKCS#12 导出口令"
          />
        </el-form-item>
        <el-form-item label="确认口令" required :error="renewalPkcs12ConfirmError">
          <el-input
            v-model="renewalPkcs12ConfirmPassword"
            type="password"
            show-password
            autocomplete="new-password"
            placeholder="请再次输入导出口令"
          />
        </el-form-item>
      </el-form>
      <el-checkbox v-if="hasRenewalClientTarget" v-model="renewalClientConfirmed" class="renewal-client-confirm">
        已确认原客户端私钥仍然存在且可用
      </el-checkbox>
      <template #footer>
        <el-button @click="renewalOpen = false">取消</el-button>
        <el-button type="primary" icon="Timer" :loading="submitLoading" :disabled="!renewalCanSubmit" @click="submitRenewal">确认续期</el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="issueResultOpen"
      title="证书签发结果"
      width="min(980px, calc(100vw - 24px))"
      top="5dvh"
      append-to-body
      class="issue-result-dialog"
      @open="resetResultContent"
    >
      <div class="issue-result-body">
        <div v-if="issueResult.storageType === 'USB_KEY' || issueResult.encStorageType === 'USB_KEY'" class="issue-result-storage">
          <el-alert :title="`${issueResultLabel}证书已写入 USBKey`" type="success" show-icon :closable="false" />
          <el-descriptions :column="2" border size="small" class="issue-result-info">
            <template v-if="issueResult.storageType === 'USB_KEY'">
              <el-descriptions-item label="签名证书应用">{{ issueResultStorageInfo.application || '-' }}</el-descriptions-item>
              <el-descriptions-item label="签名证书容器">{{ issueResultStorageInfo.container || '-' }}</el-descriptions-item>
            </template>
            <template v-if="issueResult.encStorageType === 'USB_KEY'">
              <el-descriptions-item label="加密证书应用">{{ issueResultEncStorageInfo.application || '-' }}</el-descriptions-item>
              <el-descriptions-item label="加密证书容器">{{ issueResultEncStorageInfo.container || '-' }}</el-descriptions-item>
            </template>
          </el-descriptions>
        </div>
        <el-alert
          v-if="issueResult.storageType === 'CLIENT' || issueResult.encStorageType === 'CLIENT'"
          :class="{ 'issue-result-hint': showDualClientHint }"
          :title="
            issueResultType === 'cert_renewal'
              ? '续期证书已生成，可点击下载证书。原私钥仍由客户端持有。'
              : showDualClientHint
                ? '签名证书私钥由客户端持有；加密证书密钥由 KMC 管理，可在加密证书区下载 P12。'
                : `${issueResultLabel}证书已生成，可点击下载证书；对应私钥由客户端持有。`
          "
          :type="showDualClientHint ? 'info' : 'success'"
          show-icon
          :closable="false"
        />
        <el-alert
          v-if="issueResult.storageType === 'EMPLOYEE_PFX' || issueResult.encStorageType === 'EMPLOYEE_PFX'"
          title="续期证书已生成。可在员工证书台账下载新版本 PFX。"
          type="success"
          show-icon
          :closable="false"
        />
        <el-alert
          v-if="issueResult.storageType === 'RA' || issueResult.encStorageType === 'RA'"
          :title="
            issueResultType === 'cert_renewal' && renewalRaDownloadStatus === 'success'
              ? '续期证书保持 RA 私钥托管，PKCS#12 已发起下载。'
              : `${issueResultLabel}证书使用 RA 私钥托管。`
          "
          :type="renewalRaDownloadStatus === 'error' ? 'warning' : 'success'"
          show-icon
          :closable="false"
        />
        <section class="issue-result-card">
          <h3>
            <el-icon><Document /></el-icon>{{ hasEncryptionResult ? '签名证书' : '证书信息' }}
          </h3>
          <el-descriptions :column="2" border size="small" class="issue-result-info">
            <el-descriptions-item label="证书ID">{{ issueResult.certId || '-' }}</el-descriptions-item>
            <el-descriptions-item label="序列号">{{ issueResult.serialNumber || '-' }}</el-descriptions-item>
            <el-descriptions-item label="证书主题" :span="2">{{ formatCertificateSubject(issueResult.subject) }}</el-descriptions-item>
            <el-descriptions-item label="生效时间">{{ parseTime(issuedDates.notBefore) || '-' }}</el-descriptions-item>
            <el-descriptions-item label="到期时间">{{ parseTime(issuedDates.notAfter) || '-' }}</el-descriptions-item>
          </el-descriptions>
          <div class="issue-result-actions">
            <el-dropdown
              v-if="issueResult.cert"
              trigger="click"
              @command="(format) => downloadResultCertificate(issueResult.certId, issueResult.cert, issueResult.serialNumber || 'ra-cert', format)"
            >
              <el-button class="issue-result-primary" type="primary" icon="Download">
                {{ hasEncryptionResult ? '下载签名证书' : '下载证书' }} <el-icon class="el-icon--right"><ArrowDown /></el-icon>
              </el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item v-for="item in resultDownloadFormats" :key="item.format" :command="item.format">{{
                    item.label
                  }}</el-dropdown-item>
                  <el-dropdown-item v-if="issueResult.certId && !kmcResult" command="pfx" divided>PFX 证书包</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
            <el-button
              v-if="issueResult.fileBase64"
              class="issue-result-p12"
              type="primary"
              plain
              icon="Download"
              @click="downloadKeyStore(issueResult)"
              >下载{{ hasEncryptionResult ? '签名证书' : '' }} {{ issueResult.fileName?.endsWith('.jks') ? 'JKS' : 'P12' }}</el-button
            >
            <el-button
              v-else-if="kmcResult && !hasEncryptionResult"
              class="issue-result-p12"
              type="primary"
              plain
              icon="Download"
              :loading="kmcP12Loading"
              @click="downloadKmcResult"
              >下载 P12</el-button
            >
            <el-button class="issue-result-copy" icon="CopyDocument" @click="copyCert(issueResult.cert)">{{
              hasEncryptionResult ? '复制签名证书' : '复制证书'
            }}</el-button>
            <el-button v-if="canSyncIntranet" class="issue-result-sync" icon="DocumentAdd" @click="openIntranetCertLedger(issueResult)"
              >同步到证书管理</el-button
            >
          </div>
          <IssuedCertificateContent v-model:expanded="signContentExpanded" :certificate="issueResult.cert" />
        </section>
        <section v-if="hasEncryptionResult" class="issue-result-card">
          <h3>
            <el-icon><Lock /></el-icon>加密证书
          </h3>
          <el-descriptions :column="2" border size="small" class="issue-result-info">
            <el-descriptions-item label="加密证书ID">{{ issueResult.encCertId || '-' }}</el-descriptions-item>
            <el-descriptions-item label="加密序列号">{{ issueResult.encSerialNumber || '-' }}</el-descriptions-item>
          </el-descriptions>
          <div class="issue-result-actions">
            <el-dropdown
              v-if="issueResult.encCert"
              trigger="click"
              @command="
                (format) => downloadResultCertificate(issueResult.encCertId, issueResult.encCert, issueResult.encSerialNumber || 'enc-cert', format)
              "
            >
              <el-button class="issue-result-primary" type="primary" icon="Download"
                >下载加密证书 <el-icon class="el-icon--right"><ArrowDown /></el-icon
              ></el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item v-for="item in resultDownloadFormats" :key="item.format" :command="item.format">{{
                    item.label
                  }}</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
            <el-button
              v-if="canDownloadEncryptionP12"
              class="issue-result-p12"
              type="primary"
              plain
              icon="Download"
              :loading="kmcP12Loading"
              @click="downloadKmcResult"
              >下载加密证书 P12</el-button
            >
            <el-button
              v-if="canDownloadEncryptionP12"
              class="issue-result-key"
              icon="Download"
              :loading="encryptionKeyLoading"
              @click="downloadResultEncryptionKey"
              >下载加密私钥</el-button
            >
            <el-button v-if="issueResult.encCert" class="issue-result-copy" icon="CopyDocument" @click="copyCert(issueResult.encCert)"
              >复制加密证书</el-button
            >
          </div>
          <IssuedCertificateContent v-if="issueResult.encCert" v-model:expanded="encryptionContentExpanded" :certificate="issueResult.encCert" />
        </section>
      </div>
      <template #footer>
        <div class="issue-result-footer issue-result-actions">
          <div class="result-footer-downloads">
            <el-dropdown v-if="issueResult.certId && issueResult.cert" trigger="click" @command="downloadResultZip">
              <el-button class="issue-result-primary" type="primary" icon="Download" :loading="resultZipLoading"
                >ZIP打包下载 <el-icon class="el-icon--right"><ArrowDown /></el-icon
              ></el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item v-for="format in resultZipFormats" :key="format" :command="format">{{ format.toUpperCase() }}</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
            <el-button v-if="issueResult.certId" class="issue-result-chain" type="primary" plain icon="Download" @click="downloadResultPemChain"
              >下载证书链</el-button
            >
          </div>
          <RaIssueNotificationButton v-if="issueResult.certId" class="issue-result-copy" :cert-id="issueResult.certId" />
          <el-button class="issue-result-close" @click="issueResultOpen = false">关闭</el-button>
        </div>
      </template>
    </el-dialog>

    <PfxExportDialog
      v-model="pfxOpen"
      :cert-id="issueResult.certId"
      :serial-number="issueResult.serialNumber"
      :request-pfx="packageRaIssuedPfx"
      @download="saveResultDownload"
    />

    <el-dialog v-model="detailOpen" title="待签发详情" width="720px" append-to-body>
      <el-descriptions :column="1" border>
        <el-descriptions-item label="业务类型">{{ detail.businessTypeName || '-' }}</el-descriptions-item>
        <el-descriptions-item label="业务编号">{{ detail.businessId || '-' }}</el-descriptions-item>
        <el-descriptions-item label="申请用户">{{ detail.userName || '-' }}</el-descriptions-item>
        <el-descriptions-item label="域账号">{{ detail.domainAccount || '-' }}</el-descriptions-item>
        <el-descriptions-item label="所属部门">{{ detail.deptName || '-' }}</el-descriptions-item>
        <el-descriptions-item label="原证书序列号">{{ detail.serialNumber || '-' }}</el-descriptions-item>
        <el-descriptions-item label="证书主题">{{ formatCertificateSubject(detail.subject) }}</el-descriptions-item>
        <el-descriptions-item label="根证书">{{ detail.rootName || detail.rootId || '-' }}</el-descriptions-item>
        <el-descriptions-item label="证书模板">{{ detail.profileName || '-' }}</el-descriptions-item>
        <el-descriptions-item label="申请原因">{{ detail.reason || '-' }}</el-descriptions-item>
        <el-descriptions-item label="CSR">
          <pre class="csr-preview">{{ detail.csr || '-' }}</pre>
        </el-descriptions-item>
      </el-descriptions>
    </el-dialog>
  </div>
</template>

<script setup name="RaCertIssue" lang="ts">
import { formatCertificateSubject, formatCertificateSubjectColumn } from '@/utils/raCertificateSubject';
import CertRowAction from '../components/CertRowAction.vue';
import { useRaListRefreshOnReturn } from '@/hooks/useRaListRefreshOnReturn';
import { ElMessage, ElMessageBox, FormInstance, FormRules } from 'element-plus';
import PfxExportDialog from '../components/PfxExportDialog.vue';
import RaIssueNotificationButton from './RaIssueNotificationButton.vue';
import IssuedCertificateContent from './IssuedCertificateContent.vue';
import {
  confirmRaRenewalDistribution,
  executeRaCert,
  downloadRaIssuedChain,
  downloadRaIssuedPemChain,
  downloadRaIssuedEncryptionKey,
  downloadRaIssuedPkcs12,
  packageRaIssuedPfx,
  getRaCertIssue,
  deleteRaIssueApplication,
  cancelRaIssueOperation,
  issueRaCert,
  pageRaCertIssue,
  RaCertIssue,
  RaCertIssueResult,
  DualCertIssueInfo
} from '@/api/ra/certIssue';
import { downloadRaPkcs12 } from '@/api/ra/cert';
import CertSubject, { type SubjectItem } from '@/components/CertSubject/index.vue';
import { formatProfileValidity } from '@/utils/ca/profile-validity';
import { parseJson } from '@/utils/json';
import { resolveTemplateUsages } from '@/utils/raCertUsage';
import { buildIssueSubjectItems, formatIssueSubject, readIssueCsrSubject } from '@/utils/raIssueSubject';
import { defaultIssueDuration, issueValidityUnits, resolveIssueValidity, type IssueValidityUnit } from '@/utils/raIssueValidity';
import { isKmcKeyGeneration, kmcIssuedCertificate, rsaKmcKeyRequest, rsaKmcKeySizes } from '@/utils/raKmcKeyRequest';
import SKFClient from '@/api/skf/skf_api';
import auth from '@/plugins/auth';
import { intranetCertSyncLocation } from '@/utils/raIntranetCertNavigation';
import { createIssuedZip } from '@/utils/issuedResultZip';
import { certificateDownloadBlob, issuedCertificateBlob, type IssuedCertificateFormat } from '@/utils/raCertificateDownload';

import { readIssuedCertificateValidity } from '@/utils/raIssuedCertificateValidity';
import { parseTime } from '@/utils/ruoyi';

const { proxy } = getCurrentInstance() as ComponentInternalInstance;
const router = useRouter();
const canSyncIntranet = computed(() => auth.hasPermiAnd(['ra:cert', 'ra:intranet-cert', 'ra:intranet-cert:add']));

const businessTypeOptions = [
  { label: '证书申请', value: 'cert_apply' },
  { label: '证书补办', value: 'cert_reissue' },
  { label: '证书续签', value: 'cert_renewal' },
  { label: '证书更新', value: 'cert_update' }
];

const rows = ref<RaCertIssue[]>([]);
const loading = ref(false);
const submitLoading = ref(false);
const showSearch = ref(true);
const total = ref(0);
const issueOpen = ref(false);
const detailOpen = ref(false);
const issueResultOpen = ref(false);
const signContentExpanded = ref(false);
const encryptionContentExpanded = ref(false);

function resetResultContent() {
  signContentExpanded.value = false;
  encryptionContentExpanded.value = false;
}
const renewalOpen = ref(false);
const renewalPin = ref('');
const renewalStep = ref('');
const renewalPkcs12Password = ref('');
const renewalPkcs12ConfirmPassword = ref('');
const issueResultType = ref('cert_apply');
const issueResultLabel = computed(
  () => ({ cert_apply: '签发', cert_renewal: '续期', cert_update: '更新', cert_reissue: '补办' })[issueResultType.value] || '签发'
);
const renewalRaDownloadStatus = ref<'idle' | 'success' | 'error'>('idle');
const renewalClientConfirmed = ref(false);
const renewalCheckLoading = ref(false);
const renewalUsbChecks = ref<Record<string, { ready: boolean; message: string }>>({});
const issueStep = ref('');
const current = ref<Partial<RaCertIssue>>({});
const detail = ref<Partial<RaCertIssue>>({});
const issueResult = ref<Partial<RaCertIssueResult>>({});
const hasEncryptionResult = computed(() => issueResult.value.encCertId != null || Boolean(issueResult.value.encCert));
const showDualClientHint = computed(() =>
  issueResultType.value !== 'cert_renewal' && hasEncryptionResult.value && issueResult.value.encStorageType === 'KMC'
);
const issueResultStorageInfo = computed<any>(() => parseJson(issueResult.value.storageInfo || '{}') || {});
const issueResultEncStorageInfo = computed<any>(() => parseJson(issueResult.value.encStorageInfo || '{}') || {});
const dualCertInfo = ref<DualCertIssueInfo | null>(null);
const renewalConf = computed<any>(() => parseJson(String(current.value.conf || '{}')) || {});
interface RenewalStorageTarget {
  role?: 'PRIMARY' | 'PAIRED';
  certId?: string | number;
  serialNumber?: string;
  keySource?: string;
  storageType?: string;
  storageInfo?: Record<string, any>;
  hasManagedPrivateKey?: boolean;
  ready?: boolean;
  message?: string;
}
const renewalTargets = computed<RenewalStorageTarget[]>(() => {
  if (Array.isArray(renewalConf.value.targets) && renewalConf.value.targets.length) return renewalConf.value.targets;
  return [
    {
      role: 'PRIMARY',
      certId: current.value.oldCertId,
      serialNumber: current.value.serialNumber,
      storageType: renewalConf.value.storageType,
      storageInfo: renewalConf.value.storageInfo || {},
      ready: Boolean(renewalConf.value.storageType),
      message: renewalConf.value.storageType ? '使用原存储方式续期' : '缺少原存储方式'
    }
  ];
});
const renewalStaticReady = computed(() => renewalConf.value.ready !== false && renewalTargets.value.every((target) => target.ready !== false));
const hasRenewalUsbTarget = computed(() => renewalTargets.value.some((target) => target.storageType === 'USB_KEY'));
const renewalUsbTargets = computed(() => renewalTargets.value.filter((target) => target.storageType === 'USB_KEY'));
const hasRenewalRaTarget = computed(() => renewalTargets.value.some((target) => target.storageType === 'RA'));
const renewalRaTargets = computed(() => renewalTargets.value.filter((target) => target.storageType === 'RA'));
const hasRenewalClientTarget = computed(() => renewalTargets.value.some((target) => target.storageType === 'CLIENT'));
const renewalPkcs12PasswordError = computed(() => {
  if (!renewalPkcs12Password.value) return '';
  return renewalPkcs12Password.value.length < 8 ? '导出口令至少 8 个字符' : '';
});
const renewalPkcs12ConfirmError = computed(() => {
  if (!renewalPkcs12ConfirmPassword.value) return '';
  return renewalPkcs12ConfirmPassword.value !== renewalPkcs12Password.value ? '两次输入的口令不一致' : '';
});
const renewalPkcs12Ready = computed(
  () => !hasRenewalRaTarget.value || (renewalPkcs12Password.value.length >= 8 && renewalPkcs12ConfirmPassword.value === renewalPkcs12Password.value)
);
const renewalUsbReady = computed(() =>
  renewalTargets.value
    .filter((target) => target.storageType === 'USB_KEY')
    .every((target) => renewalUsbChecks.value[renewalTargetKey(target)]?.ready === true)
);
const renewalCanSubmit = computed(
  () =>
    renewalStaticReady.value &&
    (!hasRenewalUsbTarget.value || (Boolean(renewalPin.value) && renewalUsbReady.value)) &&
    renewalPkcs12Ready.value &&
    (!hasRenewalClientTarget.value || renewalClientConfirmed.value)
);
const renewalReadyMessage = computed(() => {
  if (!renewalStaticReady.value) return renewalConf.value.readinessMessage || '原存储信息不完整，不能执行续期';
  if (hasRenewalUsbTarget.value && !renewalUsbReady.value) return '请连接原 USBKey，并检测原设备、应用和容器';
  if (hasRenewalRaTarget.value && !renewalPkcs12Ready.value) return '请设置并确认至少 8 个字符的 PKCS#12 导出口令';
  if (hasRenewalClientTarget.value && !renewalClientConfirmed.value) return '请确认原客户端私钥仍然存在且可用';
  return '已具备按原存储方式续期的条件';
});
const isPostQuantumDual = computed(() => {
  if (current.value.businessType === 'cert_update') {
    const kind = String(updateConf.value.updateKind || '');
    if (kind === 'pq-dual') return true;
    if (kind === 'pq-single') return false;
  }
  if (dualCertInfo.value?.certMode !== 'dual') return false;
  const text =
    `${current.value.rootName || ''} ${dualCertInfo.value.signProfileName || ''} ${dualCertInfo.value.encryptProfileName || ''} ${current.value.profileConf || ''}`.toUpperCase();
  return text.includes('ML-DSA') || text.includes('MLDSA') || text.includes('ML-KEM') || text.includes('MLKEM');
});
const isCertUpdate = computed(() => current.value.businessType === 'cert_update');
const isCertReissue = computed(() => current.value.businessType === 'cert_reissue');
const dualIssueVerb = computed(() => (isCertUpdate.value ? '更新（换密钥）' : isCertReissue.value ? '补办' : '签发'));
const dualEncHint = computed(() => (isCertUpdate.value ? '加密侧默认 KMC 换钥' : '加密侧由 KMC 生成'));
const updateConf = computed<any>(() => parseJson(String(current.value.conf || '{}')) || {});
const isPostQuantumUpdate = computed(() => {
  const kind = String(updateConf.value.updateKind || '');
  return kind === 'pq-dual' || kind === 'pq-single' || Boolean(updateConf.value.postQuantum) || isPostQuantumDual.value;
});
const supportsDualRoot = computed(() => {
  const rootName = (current.value.rootName || '').toUpperCase();
  const algorithm = String(parseJson(String(current.value.conf || '{}'))?.rootAlgorithm || '').toUpperCase();
  return isPostQuantumDual.value || algorithm === 'SM2' || rootName.includes('SM2') || rootName.includes('ML-DSA') || rootName.includes('MLDSA');
});
const isRsaKmcEncryption = computed(() => {
  if (dualCertInfo.value?.certMode === 'dual') {
    return false;
  }
  const conf = parseJson(String(current.value.conf || '{}')) || {};
  if (String(conf.updateKind || '') === 'rsa-kmc-enc') {
    return true;
  }
  const rsaRoot = String(conf.rootAlgorithm || current.value.rootName || '')
    .toUpperCase()
    .includes('RSA');
  if (!rsaRoot) {
    return false;
  }
  if (String(conf.certUsage || '').toUpperCase() === 'ENCRYPTION' && String(conf.keySource || '').toUpperCase() === 'KMC') {
    return true;
  }
  return isKmcEncryptionProfile(current.value.profileConf, current.value.profileName);
});
const queryFormRef = ref<FormInstance>();
const issueFormRef = ref<FormInstance>();
const certProviders = ref<string[]>([]);
const certDevices = ref<string[]>([]);
const certApps = ref<string[]>([]);
let skfClientPromise: Promise<any> | null = null;

const issueTypeOptions = computed(() => {
  if (isRsaKmcEncryption.value) {
    return [
      { label: 'USB Key', value: 'usb_key' },
      { label: '签发到文件', value: 'file' }
    ];
  }
  return [
    { label: 'CSR', value: 'csr' },
    { label: 'USB Key', value: 'usb_key', disabled: isPostQuantumUpdate.value },
    { label: '签发到文件', value: 'file', disabled: isPostQuantumUpdate.value }
  ];
});

const keyUsageOptions = [
  { value: 'digitalSignature', label: '数字签名' },
  { value: 'nonRepudiation', label: '不可否认性' },
  { value: 'contentCommitment', label: '内容承诺' },
  { value: 'keyEncipherment', label: '密钥加密' },
  { value: 'dataEncipherment', label: '数据加密' },
  { value: 'keyAgreement', label: '密钥协商' },
  { value: 'keyCertSign', label: '证书签名' },
  { value: 'cRLSign', label: 'CRL签名' },
  { value: 'encipherOnly', label: '仅加密' },
  { value: 'decipherOnly', label: '仅解密' }
];

const extendedKeyUsageOptions = [
  { value: 'serverAuth', label: '服务器身份验证' },
  { value: 'clientAuth', label: '客户端身份验证' },
  { value: 'codeSigning', label: '代码签名' },
  { value: 'emailProtection', label: '电子邮件保护' },
  { value: 'timeStamping', label: '时间戳' },
  { value: 'OCSPSigning', label: 'OCSP签名' },
  { value: 'ipsecEndSystem', label: 'IPSec终端系统' },
  { value: 'ipsecTunnel', label: 'IPSec隧道' },
  { value: 'ipsecUser', label: 'IPSec用户' },
  { value: 'anyExtendedKeyUsage', label: '任意增强密钥用法' }
];

const queryParams = reactive({
  pageNum: 1,
  pageSize: 10,
  businessType: '',
  keyword: '',
  userInfo: ''
});

const issueForm = reactive({
  kmcKeySize: 2048,
  issueType: 'csr' as 'csr' | 'usb_key' | 'file',
  csr: '',
  subject: '',
  notBefore: null as Date | null,
  validityAmount: undefined as number | undefined,
  validityUnit: 'day' as IssueValidityUnit,
  subjectItems: [] as SubjectItem[],
  extensionItems: [] as any[],
  provider: '',
  device: '',
  appName: '',
  containerName: '',
  pin: '',
  fileFormat: 'PKCS12' as const,
  filePassword: ''
});

const kmcKeySizes = computed(() => rsaKmcKeySizes(current.value.profileConf));
const issueOpenedAt = ref(new Date());
const customIssueDuration = ref(false);
const showIssueValidity = computed(() => current.value.businessType === 'cert_apply');
const csrSubject = computed(() => {
  if (!issueForm.csr.trim()) return '';
  try {
    return readIssueCsrSubject(issueForm.csr);
  } catch {
    return '';
  }
});
const issueValidityLimits = computed(() => {
  const primary = parseJson(current.value.profileConf || '{}')?.validity;
  return dualCertInfo.value?.certMode === 'dual' ? [primary, current.value.encryptionProfileValidity] : [primary];
});
const issueValidityPreview = computed(() => {
  try {
    return { expiry: getIssueValidity().expiry, error: '' };
  } catch (error) {
    return { expiry: undefined, error: (error as Error).message };
  }
});

function getIssueValidity(): ReturnType<typeof resolveIssueValidity> {
  if (!showIssueValidity.value) return {};
  const start = issueForm.notBefore;
  const result = resolveIssueValidity(start, issueForm.validityAmount, issueForm.validityUnit, issueValidityLimits.value, issueOpenedAt.value);
  if (start && current.value.issuerNotAfter) {
    const caExpiry = Date.parse(current.value.issuerNotAfter);
    if (start.getTime() >= caExpiry || (result.expiry && result.expiry.getTime() > caExpiry)) {
      throw new Error('证书有效期不能超过签发 CA 的到期时间');
    }
  }
  return result;
}

function applyDefaultIssueDuration(start = issueForm.notBefore) {
  if (customIssueDuration.value || !start) return;
  const maximum = defaultIssueDuration(start, issueValidityLimits.value, current.value.issuerNotAfter);
  issueForm.validityAmount = maximum?.value;
  if (maximum) issueForm.validityUnit = maximum.unit;
}

function issueValidityRequest(validity: ReturnType<typeof getIssueValidity>) {
  if (showIssueValidity.value && issueForm.notBefore && issueForm.notBefore.getTime() <= Date.now()) {
    return { startAtIssuance: true, validityAmount: issueForm.validityAmount, validityUnit: issueForm.validityUnit };
  }
  return { notBefore: validity.notBefore, notAfter: validity.notAfter };
}

function disablePastIssueDate(value: Date) {
  return value.getTime() < new Date().setHours(0, 0, 0, 0);
}

const rules: FormRules = {
  issueType: [{ required: true, message: '请选择签发方式', trigger: 'change' }],
  csr: [
    {
      validator: (_rule, value, callback) => {
        if (isRsaKmcEncryption.value || issueForm.issueType !== 'csr') {
          callback();
          return;
        }
        if (!String(value || '').trim()) {
          callback(new Error('CSR不能为空'));
          return;
        }
        try {
          readIssueCsrSubject(value);
          callback();
        } catch {
          callback(new Error('CSR 格式不正确'));
        }
      },
      trigger: 'blur'
    }
  ],
  subject: [
    {
      validator: (_rule, value, callback) => {
        if ((issueForm.issueType !== 'csr' || isRsaKmcEncryption.value) && issueForm.subjectItems.length === 0 && !String(value || '').trim()) {
          if (isCertUpdate.value) {
            callback();
            return;
          }
          callback(new Error('证书主题不能为空'));
          return;
        }
        callback();
      },
      trigger: 'blur'
    }
  ],
  provider: [{ required: true, message: '请选择设备提供商', trigger: 'change' }],
  device: [{ required: true, message: '请选择设备', trigger: 'change' }],
  appName: [{ required: true, message: '请选择应用', trigger: 'change' }],
  containerName: [{ required: true, message: '请输入容器名', trigger: 'blur' }],
  pin: [{ required: true, message: '请输入User PIN', trigger: 'blur' }],
  fileFormat: [{ required: true, message: '请选择文件格式', trigger: 'change' }],
  filePassword: [{ required: true, message: '请输入文件密码', trigger: 'blur' }]
};

function parsePage(res: any) {
  const page = res.data || res;
  return {
    rows: page.rows || page.records || [],
    total: page.total || 0
  };
}

function updateKindTag(row: RaCertIssue) {
  if (row.businessType !== 'cert_update') return '';
  const kind = String((parseJson(String(row.conf || '{}')) || {}).updateKind || '');
  if (kind.endsWith('-dual')) return '双证';
  if (kind === 'rsa-kmc-enc') return 'RSA-KMC';
  if (kind.startsWith('pq-')) return '抗量子';
  return '';
}

let listVersion = 0;

async function getList() {
  const version = ++listVersion;
  loading.value = true;
  try {
    const res = await pageRaCertIssue({
      pageNum: queryParams.pageNum,
      pageSize: queryParams.pageSize,
      businessType: queryParams.businessType || undefined,
      keyword: queryParams.keyword || undefined,
      userInfo: queryParams.userInfo || undefined
    });
    if (version !== listVersion) return;
    const page = parsePage(res);
    rows.value = page.rows;
    total.value = page.total;
  } finally {
    if (version === listVersion) loading.value = false;
  }
}

function handleQuery() {
  queryParams.pageNum = 1;
  getList();
}

function resetQuery() {
  queryFormRef.value?.resetFields();
  queryParams.businessType = '';
  queryParams.keyword = '';
  queryParams.userInfo = '';
  handleQuery();
}

function isExecuteType(_type?: string) {
  return false;
}

async function handleExecute(row: RaCertIssue) {
  try {
    await proxy?.$modal.confirm(`确认对证书 ${row.serialNumber || '-'} 执行${row.businessTypeName || '该操作'}？执行后将立即调用 CA。`);
  } catch {
    return;
  }
  loading.value = true;
  try {
    const res = await executeRaCert(row.businessType, row.businessId);
    proxy?.$modal.msgSuccess(`执行成功，证书序列号：${res.data?.serialNumber || row.serialNumber || '-'}`);
    await getList();
  } finally {
    loading.value = false;
  }
}

function isReissueRevocationPending(row: RaCertIssue) {
  return row.businessType === 'cert_reissue' && row.issueStatusName === '新证已生成，待吊销旧证';
}

async function handleIssue(row: RaCertIssue) {
  if (isReissueRevocationPending(row)) {
    try {
      await proxy?.$modal.confirm('新证书已生成。本次只继续吊销旧证书，不会再次签发；完成后可从证书列表下载新证书。');
    } catch {
      return;
    }
    loading.value = true;
    try {
      const response = await issueRaCert('cert_reissue', row.businessId, {});
      issueResultType.value = 'cert_reissue';
      renewalRaDownloadStatus.value = 'idle';
      kmcResult.value = undefined;
      issueResult.value = response.data || {};
      issueResultOpen.value = true;
      proxy?.$modal.msgSuccess('补办完成，旧证书已吊销');
    } finally {
      await getList();
    }
    return;
  }
  if (isExecuteType(row.businessType)) {
    await handleExecute(row);
    return;
  }
  const res = await getRaCertIssue(row.businessType, row.businessId);
  current.value = res.data || row;
  if (current.value.businessType === 'cert_renewal') {
    renewalPin.value = '';
    renewalStep.value = '';
    renewalPkcs12Password.value = '';
    renewalPkcs12ConfirmPassword.value = '';
    renewalRaDownloadStatus.value = 'idle';
    renewalClientConfirmed.value = false;
    renewalUsbChecks.value = {};
    renewalOpen.value = true;
    if (hasRenewalUsbTarget.value && renewalStaticReady.value) {
      nextTick(() => checkRenewalStorage(false));
    }
    return;
  }
  // 解析conf中的双证书信息
  dualCertInfo.value = null;
  if (current.value.conf) {
    try {
      const confData = typeof current.value.conf === 'string' ? JSON.parse(current.value.conf) : current.value.conf;
      if (confData?.certMode === 'dual' || String(confData?.updateKind || '').endsWith('-dual')) {
        dualCertInfo.value = {
          certMode: 'dual',
          signProfileId: confData.signProfileId || current.value.profileId,
          signProfileName: confData.signProfileName || current.value.profileName,
          encryptProfileId: confData.encryptProfileId,
          encryptProfileName: confData.encryptProfileName
        };
      }
    } catch (e) {
      /* ignore parse error */
    }
  }
  resetIssueForm();
  issueOpenedAt.value = new Date();
  if (showIssueValidity.value) {
    issueForm.notBefore = issueOpenedAt.value;
    customIssueDuration.value = false;
    applyDefaultIssueDuration();
  }
  issueForm.kmcKeySize = kmcKeySizes.value[0] || 2048;
  issueForm.csr = current.value.csr || '';
  issueForm.subject = current.value.subject || '';
  issueForm.subjectItems = buildIssueSubjectItems(parseJson(current.value.profileConf || '{}')?.subject, current.value.subject);
  issueForm.extensionItems = buildIssueExtensionItems(parseJson(current.value.profileConf || '{}')?.extensions || []);
  if (isPostQuantumUpdate.value) {
    issueForm.issueType = 'csr';
  } else if (isRsaKmcEncryption.value) {
    issueForm.issueType = 'usb_key';
  }
  issueStep.value = '';
  issueOpen.value = true;
  if (issueForm.issueType === 'usb_key') {
    await refreshCertProviders();
  }
}

async function submitRenewal() {
  if (!current.value.businessId) return;
  if (!renewalStaticReady.value) {
    ElMessage.error(renewalReadyMessage.value);
    return;
  }
  if (hasRenewalClientTarget.value && !renewalClientConfirmed.value) {
    ElMessage.warning('请确认原客户端私钥仍然存在且可用');
    return;
  }
  if (hasRenewalRaTarget.value && !renewalPkcs12Ready.value) {
    ElMessage.warning('请设置并确认至少 8 个字符的 PKCS#12 导出口令');
    return;
  }
  if (hasRenewalUsbTarget.value) {
    if (!renewalPin.value) {
      ElMessage.warning('请输入 USBKey User PIN');
      return;
    }
    renewalStep.value = '正在验证原 USBKey、目标容器和 User PIN...';
    const ready = await checkRenewalStorage(true);
    if (!ready) {
      renewalStep.value = '原 USBKey 条件验证失败，请根据校验说明处理后重试';
      return;
    }
  }
  submitLoading.value = true;
  let renewalId: string | number = current.value.businessId;
  try {
    renewalStep.value = '原存储条件验证通过，正在向 CA 发起续期签发...';
    const res = await issueRaCert('cert_renewal', renewalId, {
      originalPrivateKeyConfirmed: hasRenewalClientTarget.value ? renewalClientConfirmed.value : undefined
    });
    const result = res.data;
    if (!result) throw new Error('续期接口未返回证书');
    renewalId = result.renewalId || renewalId;
    if (result.storageType === 'USB_KEY') {
      renewalStep.value = `CA 已完成签发，正在写入签名证书到 ${storageLocationText(result.storageInfo)}...`;
      await writeRenewedUsbCert(result.storageInfo, result.cert, true);
    }
    if (result.encStorageType === 'USB_KEY' && result.encCert) {
      renewalStep.value = `正在写入加密证书到 ${storageLocationText(result.encStorageInfo)}...`;
      await writeRenewedUsbCert(result.encStorageInfo, result.encCert, false);
    }
    if (result.storageType === 'RA' || result.encStorageType === 'RA') {
      renewalStep.value = 'CA 已完成签发，正在使用原托管私钥生成 PKCS#12...';
      try {
        await downloadRenewedRaPkcs12(result);
        renewalRaDownloadStatus.value = 'success';
      } catch (error: any) {
        renewalRaDownloadStatus.value = 'error';
        ElMessage.warning(`续期成功，但 PKCS#12 自动下载失败：${error?.message || '请在证书列表中重新下载'}`);
      }
    }
    renewalStep.value = '续期证书分发处理完成，正在确认结果...';
    await confirmRaRenewalDistribution(renewalId, true, '续期证书处理完成');
    renewalOpen.value = false;
    issueResultType.value = 'cert_renewal';
    kmcResult.value = undefined;
    issueResult.value = result;
    issueResultOpen.value = true;
    ElMessage.success('证书续期成功');
    await getList();
  } catch (error: any) {
    renewalStep.value = `续期执行失败：${error?.message || '未知错误'}`;
    await confirmRaRenewalDistribution(renewalId, false, error?.message || '续期证书分发失败').catch(() => undefined);
    throw error;
  } finally {
    submitLoading.value = false;
  }
}

function renewalTargetKey(target: RenewalStorageTarget) {
  return String(target.certId || target.serialNumber || target.role || 'target');
}

function renewalTargetName(target: RenewalStorageTarget) {
  return `${target.role === 'PAIRED' ? '配对证书' : '主证书'} · ${target.serialNumber || '-'}`;
}

function storageLocationText(storageJson?: string) {
  const storage = parseJson(storageJson || '{}') || {};
  return `${storage.application || '-'}/${storage.container || '-'}`;
}

async function downloadRenewedRaPkcs12(result: RaCertIssueResult) {
  const targets: Array<{ id: string | number; serial: string }> = [];
  if (result.storageType === 'RA' && result.certId) targets.push({ id: result.certId, serial: result.serialNumber || 'renewed-cert' });
  if (result.encStorageType === 'RA' && result.encCertId) {
    targets.push({ id: result.encCertId, serial: result.encSerialNumber || 'renewed-enc-cert' });
  }
  if (!targets.length) return false;
  for (const target of targets) {
    const response = await downloadRaPkcs12(target.id, renewalPkcs12Password.value);
    downloadBlob(toBlob(response, 'application/x-pkcs12'), `${target.serial}_renewed.p12`);
  }
  return true;
}

function toBlob(response: any, mimeType: string) {
  const value = response?.data instanceof Blob ? response.data : response;
  return value instanceof Blob ? value : new Blob([value], { type: mimeType });
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function storageTypeName(storageType?: string) {
  return (
    {
      USB_KEY: 'USBKey（写回原容器）',
      RA: 'RA 托管文件',
      CLIENT: '客户端持有',
      EMPLOYEE_PFX: '员工证书 PFX'
    }[String(storageType || '').toUpperCase()] ||
    storageType ||
    '未设置'
  );
}

function keySourceName(keySource?: string) {
  return { USB_KEY: 'USBKey', RA: 'RA 托管', CLIENT: '客户端', KMC: 'KMC 托管' }[String(keySource || '').toUpperCase()] || keySource || '-';
}

function renewalTargetReady(target: RenewalStorageTarget) {
  if (target.ready === false) return false;
  if (target.storageType === 'USB_KEY') return renewalUsbChecks.value[renewalTargetKey(target)]?.ready === true;
  if (target.storageType === 'CLIENT') return renewalClientConfirmed.value;
  return true;
}

function renewalTargetMessage(target: RenewalStorageTarget) {
  const usbCheck = renewalUsbChecks.value[renewalTargetKey(target)];
  return usbCheck?.message || target.message || '-';
}

async function checkRenewalStorage(verifyPin = false) {
  const usbTargets = renewalTargets.value.filter((target) => target.storageType === 'USB_KEY');
  if (!usbTargets.length) return true;
  renewalCheckLoading.value = true;
  const checks: Record<string, { ready: boolean; message: string }> = {};
  const verifiedApps = new Set<string>();
  let firstError = '';
  try {
    skfClientPromise = null;
    const skf = await getSkfClient();
    for (const target of usbTargets) {
      const key = renewalTargetKey(target);
      const storage = target.storageInfo || {};
      try {
        const providers = await withTimeout(skf.enumProvider(), 10000, '获取设备提供商超时');
        if (!providers.includes(storage.provider)) throw new Error(`未找到原设备提供商：${storage.provider || '-'}`);
        const devices = await withTimeout(skf.enumDevice(storage.provider), 10000, '获取 USBKey 设备超时');
        if (!devices.includes(storage.device)) throw new Error(`未找到原 USBKey 设备：${storage.device || '-'}`);
        const applications = await withTimeout(skf.enumApplication(storage.provider, storage.device), 10000, '获取 USBKey 应用超时');
        if (!applications.includes(storage.application)) throw new Error(`未找到原应用：${storage.application || '-'}`);
        const containers = await withTimeout(skf.enumContainer(storage.provider, storage.device, storage.application), 10000, '获取 USBKey 容器超时');
        if (!containers.includes(storage.container)) throw new Error(`未找到原容器：${storage.container || '-'}`);
        const appPath = `${storage.provider}/${storage.device}/${storage.application}`;
        if (verifyPin && !verifiedApps.has(appPath)) {
          const pinValid = await withTimeout(skf.checkPIN(appPath, renewalPin.value), 15000, '验证 PIN 超时');
          if (pinValid === false) throw new Error('USBKey User PIN 验证失败');
          verifiedApps.add(appPath);
        }
        checks[key] = { ready: true, message: verifyPin ? '原容器存在，PIN 验证通过' : '原设备、应用和容器均存在' };
      } catch (error: any) {
        const message = error?.message || String(error) || '原 USBKey 检测失败';
        checks[key] = { ready: false, message };
        if (!firstError) firstError = message;
      }
    }
  } catch (error: any) {
    firstError = error?.message || String(error) || '无法连接 SKF 服务';
    usbTargets.forEach((target) => {
      checks[renewalTargetKey(target)] = { ready: false, message: `无法连接 SKF 服务：${firstError}` };
    });
  } finally {
    renewalUsbChecks.value = checks;
    renewalCheckLoading.value = false;
  }
  if (firstError && verifyPin) ElMessage.error(firstError);
  return !firstError;
}

async function writeRenewedUsbCert(storageJson: string | undefined, cert: string, isSignCert: boolean) {
  const storage = parseJson(storageJson || '{}') || {};
  if (!storage.provider || !storage.device || !storage.application || !storage.container) {
    throw new Error('续期证书缺少原 USBKey 容器信息');
  }
  const skf = await getSkfClient();
  await skf.checkPIN(`${storage.provider}/${storage.device}/${storage.application}`, renewalPin.value);
  await skf.importCertificate(storage.provider, storage.device, storage.application, storage.container, isSignCert, cert);
}

function canCancelOperation(row: RaCertIssue) {
  return ['cert_renewal', 'cert_update', 'cert_reissue'].includes(row.businessType) && !isReissueRevocationPending(row);
}

async function handleDelete(row: RaCertIssue) {
  const newApplication = row.businessType === 'cert_apply';
  const action = newApplication ? '删除' : '取消';
  const requestName = newApplication ? '证书申请' : (row.businessTypeName || '证书业务') + '申请';
  const confirmed = await ElMessageBox.confirm(`确定${action}待签发的${requestName} ${row.businessId} 吗？`, `${action}申请`, {
    confirmButtonText: newApplication ? '删除' : '确认取消',
    cancelButtonText: '取消',
    type: 'warning'
  }).then(
    () => true,
    () => false
  );
  if (!confirmed) return;
  if (newApplication) {
    await deleteRaIssueApplication(row.businessId);
  } else {
    await cancelRaIssueOperation(row.businessType, row.businessId);
  }
  ElMessage.success(`申请已${action}`);
  if (
    queryParams.pageNum > 1 &&
    rows.value.length === 1 &&
    rows.value[0].businessId === row.businessId &&
    rows.value[0].businessType === row.businessType
  ) {
    queryParams.pageNum--;
  }
  await getList();
}

async function handleDetail(row: RaCertIssue) {
  const res = await getRaCertIssue(row.businessType, row.businessId);
  detail.value = res.data || row;
  detailOpen.value = true;
}

function submitIssue() {
  issueFormRef.value?.validate(async (valid) => {
    if (!valid || !current.value.businessType || current.value.businessId === undefined) {
      return;
    }
    if (!isCertUpdate.value && !validateIssueExtensions()) {
      return;
    }
    if (isPostQuantumUpdate.value && issueForm.issueType !== 'csr') {
      ElMessage.error('抗量子证书只支持客户端生成密钥并提交 CSR');
      return;
    }
    if (isRsaKmcEncryption.value && issueForm.issueType === 'csr') {
      ElMessage.error('RSA加密单证由 KMC 生成密钥，请选择 USB Key 或签发到文件');
      return;
    }
    if (isCertUpdate.value && issueForm.issueType === 'usb_key') {
      const oldContainer = String(updateConf.value?.storageInfo?.container || '');
      if (oldContainer && oldContainer === issueForm.containerName) {
        ElMessage.error('USBKey 更新必须使用新容器，禁止覆盖旧容器');
        return;
      }
    }
    let validity: ReturnType<typeof getIssueValidity>;
    try {
      validity = getIssueValidity();
    } catch (error) {
      ElMessage.warning((error as Error).message);
      return;
    }
    submitLoading.value = true;
    issueStep.value = isCertUpdate.value ? '正在调用 CA 执行证书更新（换密钥）...' : '正在调用 CA 执行证书签发...';
    try {
      const kmcRequest = isRsaKmcEncryption.value && !isCertUpdate.value ? rsaKmcKeyRequest(current.value.profileConf, issueForm.kmcKeySize) : {};
      const subject = resolveIssueSubject();
      let csr = issueForm.csr;
      // GM3000 discards native PIN authentication when its application handle closes.
      const operationPin = issueForm.provider === 'GM3000' ? issueForm.pin : null;
      if (issueForm.issueType === 'usb_key') {
        issueStep.value = '正在连接 SKF 服务并验证 USB Key PIN...';
        const skf = await getSkfClient();
        if (!operationPin) {
          const appPath = `${issueForm.provider}/${issueForm.device}/${issueForm.appName}`;
          await withTimeout(skf.checkPIN(appPath, issueForm.pin), 15000, '验证 PIN 超时');
        }
        if (!isRsaKmcEncryption.value) {
          issueStep.value = '正在 USB Key 中生成密钥并创建 CSR...';
          const p10Res = await withTimeout(
            skf.createPKCS10(
              issueForm.provider,
              issueForm.device,
              issueForm.appName,
              subject,
              resolveKeyAlgorithm(),
              resolveKeySize(),
              issueForm.containerName,
              operationPin
            ),
            30000,
            '生成 CSR 超时'
          );
          csr = p10Res?.pem || p10Res?.csr || p10Res;
        } else {
          issueStep.value = '正在 USB Key 中生成 RSA 封装密钥并创建 CSR...';
          const wrapP10Res = await withTimeout(
            skf.createPKCS10(
              issueForm.provider,
              issueForm.device,
              issueForm.appName,
              subject,
              'RSA',
              resolveKeySize() || 2048,
              issueForm.containerName,
              operationPin
            ),
            30000,
            '生成封装 CSR 超时'
          );
          csr = wrapP10Res?.pem || wrapP10Res?.csr || wrapP10Res;
        }
      }
      const res = await issueRaCert(current.value.businessType, current.value.businessId, {
        ...kmcRequest,
        issueType: issueForm.issueType,
        csr: csr || undefined,
        subject: subject || undefined,
        ...issueValidityRequest(validity),
        extensions: buildIssueExtensionsPayload(),
        fileFormat: issueForm.issueType === 'file' ? issueForm.fileFormat : undefined,
        filePassword: issueForm.issueType === 'file' ? issueForm.filePassword : undefined,
        provider: issueForm.issueType === 'usb_key' ? issueForm.provider : undefined,
        device: issueForm.issueType === 'usb_key' ? issueForm.device : undefined,
        application: issueForm.issueType === 'usb_key' ? issueForm.appName : undefined,
        container: issueForm.issueType === 'usb_key' ? issueForm.containerName : undefined
      });
      const data = res.data;
      const kmc = kmcIssuedCertificate(data, isRsaKmcEncryption.value);
      if (issueForm.issueType === 'usb_key' && res.data?.cert) {
        const skf = await getSkfClient();
        if (kmc && !data?.encCertId) {
          if (!res.data.encryptionPrivateKey) {
            throw new Error('CA未返回可写入 USBKey 的 RSA 加密私钥材料');
          }
          issueStep.value = '正在写入 KMC RSA 加密密钥对到 USB Key...';
          await withTimeout(
            skf.importKeyPair(
              issueForm.provider,
              issueForm.device,
              issueForm.appName,
              issueForm.containerName,
              'RSA',
              res.data.encryptionPrivateKey,
              res.data.wrapKey || '',
              res.data.symmetricMode || 'ECB',
              operationPin
            ),
            30000,
            '写入 KMC RSA 加密密钥对超时'
          );
          issueStep.value = '正在写入加密证书到 USB Key...';
          await withTimeout(
            skf.importCertificate(
              issueForm.provider,
              issueForm.device,
              issueForm.appName,
              issueForm.containerName,
              false,
              res.data.cert,
              operationPin
            ),
            30000,
            '写入 USB Key 证书超时'
          );
        } else {
          issueStep.value = '正在写入证书到 USB Key...';
          await withTimeout(
            skf.importCertificate(
              issueForm.provider,
              issueForm.device,
              issueForm.appName,
              issueForm.containerName,
              true,
              res.data.cert,
              operationPin
            ),
            30000,
            '写入 USB Key 证书超时'
          );
          if (res.data.encCert) {
            if (!res.data.encryptionPrivateKey) {
              throw new Error('CA未返回可写入 USBKey 的加密私钥材料');
            }
            issueStep.value = '正在写入 KMC 加密密钥对到 USB Key...';
            await withTimeout(
              skf.importKeyPair(
                issueForm.provider,
                issueForm.device,
                issueForm.appName,
                issueForm.containerName,
                'SM2',
                res.data.encryptionPrivateKey,
                '',
                'ECB',
                operationPin
              ),
              30000,
              '写入 KMC 加密密钥对超时'
            );
            issueStep.value = '正在写入加密证书到 USB Key...';
            await withTimeout(
              skf.importCertificate(
                issueForm.provider,
                issueForm.device,
                issueForm.appName,
                issueForm.containerName,
                false,
                res.data.encCert,
                operationPin
              ),
              30000,
              '写入加密证书超时'
            );
          }
        }
      }
      issueStep.value = '证书签发成功，正在刷新待签发列表...';
      issueResultType.value = current.value.businessType;
      renewalRaDownloadStatus.value = 'idle';
      kmcResult.value = kmc;
      issueResult.value = data || {};
      const doneLabel = isCertReissue.value ? '补办' : isCertUpdate.value ? '更新' : '签发';
      proxy?.$modal.msgSuccess(`${doneLabel}成功，证书序列号：${res.data?.serialNumber || '-'}`);
      issueOpen.value = false;
      issueResultOpen.value = true;
      await getList();
    } catch (error) {
      if (current.value.businessType === 'cert_reissue') {
        try {
          await getList();
          const pending = rows.value.find(
            (row) => row.businessType === 'cert_reissue' && String(row.businessId) === String(current.value.businessId)
          );
          if (pending && isReissueRevocationPending(pending)) {
            current.value = pending;
            issueOpen.value = false;
          }
        } catch {
          // 刷新失败时保留表单，避免将未知签发状态当作已保存新证。
        }
      }
      throw error;
    } finally {
      submitLoading.value = false;
      issueStep.value = '';
    }
  });
}

function closeIssueDialog() {
  issueStep.value = '';
  issueFormRef.value?.clearValidate();
}

function resetIssueForm() {
  issueForm.kmcKeySize = 2048;
  issueForm.issueType = 'csr';
  issueForm.csr = '';
  issueForm.subject = '';
  issueForm.notBefore = null;
  issueForm.validityAmount = undefined;
  issueForm.validityUnit = 'day';
  issueForm.subjectItems = [];
  issueForm.extensionItems = [];
  issueForm.provider = '';
  issueForm.device = '';
  issueForm.appName = '';
  issueForm.containerName = `cert-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
  issueForm.pin = '';
  issueForm.fileFormat = 'PKCS12';
  issueForm.filePassword = '';
  certProviders.value = [];
  certDevices.value = [];
  certApps.value = [];
  issueFormRef.value?.clearValidate();
}

async function handleIssueTypeChange(value: string | number | boolean) {
  if (isPostQuantumUpdate.value && value !== 'csr') {
    issueForm.issueType = 'csr';
    ElMessage.warning('抗量子证书不支持 USBKey 或 RA 生成密钥，请提交客户端 CSR');
    return;
  }
  if (isRsaKmcEncryption.value && value === 'csr') {
    issueForm.issueType = 'usb_key';
    ElMessage.warning('RSA加密单证由 KMC 生成密钥，无需提交 CSR');
    return;
  }
  issueForm.issueType = value as any;
  issueFormRef.value?.clearValidate();
  if (issueForm.issueType === 'usb_key') {
    await refreshCertProviders();
  }
}

function resolveIssueSubject() {
  if (issueForm.issueType === 'csr' && !isRsaKmcEncryption.value) {
    return undefined;
  }
  if (issueForm.subjectItems.length === 0) {
    return issueForm.subject;
  }
  return formatIssueSubject(issueForm.subjectItems);
}

function getExtensionTypeMeta(ext: any) {
  const type = ext?.type;
  if (typeof type === 'object') {
    return {
      oid: type.oid || '',
      description: type.description || type.name || type.oid || ''
    };
  }
  return {
    oid: '',
    description: String(type || '')
  };
}

function normalizeExtensionKey(description: string) {
  return (description || '').replace(/[-_\s]/g, '').toLowerCase();
}

function getExtensionLabel(ext: any) {
  const meta = getExtensionTypeMeta(ext);
  const key = normalizeExtensionKey(meta.description);
  const labels: Record<string, string> = {
    subjectalternativename: '主体备用名称',
    keyusage: '密钥用法',
    extendedkeyusage: '增强密钥用法',
    basicconstraints: '基本约束',
    certificatepolicies: '证书策略',
    subjectinfoaccess: '主体信息访问'
  };
  return labels[key] || meta.description || meta.oid || '扩展信息';
}

function defaultSanMode(modes?: string[]) {
  return modes?.find((mode) => mode.toLowerCase() === 'dnsname') ?? modes?.[0] ?? 'DNSName';
}

function buildIssueExtensionItems(extensions: any[]) {
  return (extensions || [])
    .filter((ext: any) => ext?.inRequest === 'required' || ext?.inRequest === 'optional' || (ext?.required && ext?.subjectAltName))
    .map((ext: any, index: number) => {
      const meta = getExtensionTypeMeta(ext);
      const key = normalizeExtensionKey(meta.description);
      const modes = ext?.subjectAltName?.modes?.length ? ext.subjectAltName.modes : ['DNSName'];
      if (key === 'subjectalternativename') {
        return {
          key: `${meta.oid || meta.description || 'san'}-${index}`,
          kind: 'subjectAlternativeName',
          label: getExtensionLabel(ext),
          oid: meta.oid,
          description: meta.description,
          critical: !!ext.critical,
          required: ext.inRequest === 'required' || !!ext.required,
          modes,
          names: [{ type: defaultSanMode(modes), value: '' }]
        };
      }
      if (key === 'keyusage') {
        const rule = resolveTemplateUsages(ext?.keyUsage || ext, normalizeKeyUsageValues);
        return {
          key: `${meta.oid || meta.description || 'keyUsage'}-${index}`,
          kind: 'keyUsage',
          label: getExtensionLabel(ext),
          oid: meta.oid,
          description: meta.description,
          critical: !!ext.critical,
          required: ext.inRequest === 'required' || !!ext.required,
          ...rule,
          usages: [...rule.requiredUsages]
        };
      }
      if (key === 'extendedkeyusage') {
        const rule = resolveTemplateUsages(ext?.extendedKeyUsage || ext, normalizeExtendedKeyUsageValues);
        return {
          key: `${meta.oid || meta.description || 'extendedKeyUsage'}-${index}`,
          kind: 'extendedKeyUsage',
          label: getExtensionLabel(ext),
          oid: meta.oid,
          description: meta.description,
          critical: !!ext.critical,
          required: ext.inRequest === 'required' || !!ext.required,
          ...rule,
          usages: [...rule.requiredUsages]
        };
      }
      return {
        key: `${meta.oid || meta.description || 'ext'}-${index}`,
        kind: 'generic',
        label: getExtensionLabel(ext),
        oid: meta.oid,
        description: meta.description,
        critical: !!ext.critical,
        required: ext.inRequest === 'required' || !!ext.required,
        value: ''
      };
    });
}

function normalizeKeyUsageValues(usages: any[]) {
  if (!Array.isArray(usages)) return [];
  const validValues = new Set(keyUsageOptions.map((item) => item.value));
  return usages
    .map((usage: any) => (typeof usage === 'object' ? usage.value || usage.oid || usage.description : usage))
    .map((usage: any) => String(usage || '').trim())
    .filter((usage: string) => validValues.has(usage));
}

function canonicalizeExtendedKeyUsage(raw: any) {
  const text = String(typeof raw === 'object' ? raw?.value || raw?.oid || raw?.description || '' : raw || '').trim();
  if (!text) return '';
  const matched = extendedKeyUsageOptions.find((item) => item.value === text || item.label === text);
  if (matched) return matched.value;
  const oidMap: Record<string, string> = {
    '1.3.6.1.5.5.7.3.1': 'serverAuth',
    '1.3.6.1.5.5.7.3.2': 'clientAuth',
    '1.3.6.1.5.5.7.3.3': 'codeSigning',
    '1.3.6.1.5.5.7.3.4': 'emailProtection',
    '1.3.6.1.5.5.7.3.5': 'ipsecEndSystem',
    '1.3.6.1.5.5.7.3.6': 'ipsecTunnel',
    '1.3.6.1.5.5.7.3.7': 'ipsecUser',
    '1.3.6.1.5.5.7.3.8': 'timeStamping',
    '1.3.6.1.5.5.7.3.9': 'OCSPSigning',
    '2.5.29.37.0': 'anyExtendedKeyUsage'
  };
  return oidMap[text] || '';
}

function normalizeExtendedKeyUsageValues(usages: any[]) {
  if (!Array.isArray(usages)) return [];
  const values = usages.map((usage: any) => canonicalizeExtendedKeyUsage(usage)).filter(Boolean);
  return [...new Set(values)];
}

function getSanModeLabel(mode: string) {
  const labels: Record<string, string> = {
    DNSName: 'DNS名称',
    dNSName: 'DNS名称',
    IPAddress: 'IP地址',
    iPAddress: 'IP地址',
    rfc822Name: '邮箱',
    RFC822Name: '邮箱',
    uniformResourceIdentifier: 'URI',
    directoryName: '目录名',
    registeredID: '注册ID'
  };
  return labels[mode] || mode;
}

function getSanPlaceholder(mode: string) {
  if (mode === 'IPAddress' || mode === 'iPAddress') return '例如：192.168.1.10';
  if (mode === 'rfc822Name' || mode === 'RFC822Name') return '例如：user@example.com';
  if (mode === 'uniformResourceIdentifier') return '例如：https://example.com';
  return '例如：www.example.com';
}

function addSanName(extIndex: number) {
  const ext = issueForm.extensionItems[extIndex];
  if (!ext) return;
  ext.names.push({ type: defaultSanMode(ext.modes), value: '' });
}

function removeSanName(extIndex: number, nameIndex: number) {
  const ext = issueForm.extensionItems[extIndex];
  if (!ext || ext.names.length <= 1) return;
  ext.names.splice(nameIndex, 1);
}

function buildIssueExtensionsPayload() {
  const extensions = (issueForm.extensionItems || [])
    .map((ext: any) => {
      if (ext.kind === 'subjectAlternativeName') {
        const names = (ext.names || [])
          .filter((name: any) => name.value && String(name.value).trim())
          .map((name: any) => ({ type: name.type, value: String(name.value).trim() }));
        if (!names.length) return null;
        return {
          type: { oid: ext.oid, description: ext.description },
          critical: ext.critical,
          subjectAltName: { names }
        };
      }
      if (ext.kind === 'keyUsage') {
        const usages = normalizeKeyUsageValues([...(ext.requiredUsages || []), ...(ext.usages || [])]).filter((usage) =>
          ext.allowedUsages.includes(usage)
        );
        if (!usages.length) return null;
        return {
          type: { oid: ext.oid, description: ext.description },
          critical: ext.critical,
          keyUsage: { usages }
        };
      }
      if (ext.kind === 'extendedKeyUsage') {
        const usages = normalizeExtendedKeyUsageValues([...(ext.requiredUsages || []), ...(ext.usages || [])]).filter((usage) =>
          ext.allowedUsages.includes(usage)
        );
        if (!usages.length) return null;
        return {
          type: { oid: ext.oid, description: ext.description },
          critical: ext.critical,
          extendedKeyUsage: { usages }
        };
      }
      if (!ext.value || !String(ext.value).trim()) return null;
      let value: any = String(ext.value).trim();
      try {
        value = JSON.parse(value);
      } catch (e) {}
      return {
        type: { oid: ext.oid, description: ext.description },
        critical: ext.critical,
        value
      };
    })
    .filter(Boolean);
  return extensions.length ? JSON.stringify(extensions) : undefined;
}

function validateIssueExtensions() {
  for (const ext of issueForm.extensionItems || []) {
    if (!ext.required) continue;
    if (ext.kind === 'subjectAlternativeName') {
      const hasValue = (ext.names || []).some((name: any) => name.value && String(name.value).trim());
      if (!hasValue) {
        ElMessage.warning(`请输入${ext.label}`);
        return false;
      }
    } else if (ext.kind === 'keyUsage') {
      if (
        !normalizeKeyUsageValues([...(ext.requiredUsages || []), ...(ext.usages || [])]).filter((usage) => ext.allowedUsages.includes(usage)).length
      ) {
        ElMessage.warning(`请选择${ext.label}`);
        return false;
      }
    } else if (ext.kind === 'extendedKeyUsage') {
      if (
        !normalizeExtendedKeyUsageValues([...(ext.requiredUsages || []), ...(ext.usages || [])]).filter((usage) => ext.allowedUsages.includes(usage))
          .length
      ) {
        ElMessage.warning(`请选择${ext.label}`);
        return false;
      }
    } else if (!ext.value || !String(ext.value).trim()) {
      ElMessage.warning(`请输入${ext.label}`);
      return false;
    }
  }
  return true;
}

function resolveKeyAlgorithm() {
  const text = `${current.value.rootName || ''} ${current.value.profileName || ''}`.toUpperCase();
  return text.includes('RSA') ? 'RSA' : 'SM2';
}

function resolveKeySize() {
  const text = `${current.value.rootName || ''} ${current.value.profileName || ''}`.toUpperCase();
  const match = text.match(/RSA[-_ ]?(\d{4})/);
  return resolveKeyAlgorithm() === 'RSA' ? Number(match?.[1] || 2048) : 256;
}

function isKmcEncryptionProfile(profileConf?: string, profileName?: string) {
  const name = String(profileName || '');
  const upperName = name.toUpperCase();
  if (name.includes('加密') || upperName.includes('ENCRYPTION') || upperName.includes('TLS_ENC') || upperName.includes('TLS-ENC')) {
    return true;
  }
  let conf: any = {};
  try {
    conf = parseJson(profileConf || '{}') || {};
  } catch {
    conf = {};
  }
  if (isKmcKeyGeneration(conf.keypairGeneration)) return true;
  const category = String(conf.profileCategory || conf.certLevel || conf.metadata?.category || '').toUpperCase();
  if (category === 'DUAL_ENC' || category === 'TLS_ENC' || category.includes('ENCRYPTION')) {
    return true;
  }
  if (String(conf.dualCert?.role || '').toUpperCase() === 'ENCRYPTION') {
    return true;
  }
  const usages = collectProfileKeyUsages(conf);
  const hasSign = usages.some(
    (usage) => usage.includes('digitalsignature') || usage.includes('nonrepudiation') || usage.includes('contentcommitment')
  );
  const hasEnc = usages.some((usage) => usage.includes('encipher') || usage.includes('encrypt'));
  return hasEnc && !hasSign;
}

function collectProfileKeyUsages(conf: any) {
  const usages: string[] = [];
  const push = (value: any) => {
    if (value == null) {
      return;
    }
    if (typeof value === 'string') {
      usages.push(value.toLowerCase());
      return;
    }
    if (typeof value === 'object') {
      const token = String(value.value || value.description || value.oid || '').toLowerCase();
      if (token) {
        usages.push(token);
      }
    }
  };
  if (Array.isArray(conf?.certUsages)) {
    conf.certUsages.forEach(push);
  }
  const extensions = Array.isArray(conf?.extensions) ? conf.extensions : [];
  extensions.forEach((ext: any) => {
    const items = ext?.keyUsage?.usages || ext?.usages;
    if (Array.isArray(items)) {
      items.forEach(push);
    }
  });
  return usages;
}

const getSkfClient = async () => {
  if (skfClientPromise) {
    return skfClientPromise;
  }
  const skf = new SKFClient('ws://127.0.0.1:9001');
  skfClientPromise = skf.connect().then(async () => {
    try {
      await skf.setLanguage('CN');
    } catch (e) {}
    return skf;
  });
  return skfClientPromise;
};

async function refreshCertProviders() {
  certProviders.value = [];
  try {
    issueStep.value = '正在连接 SKF 服务并读取 USB Key 设备...';
    skfClientPromise = null;
    const skf = await getSkfClient();
    certProviders.value = await withTimeout(skf.enumProvider(), 10000, '获取设备提供商超时');
    if (certProviders.value.length > 0) {
      issueForm.provider = certProviders.value[0];
      await onCertProviderChange();
    }
  } catch (e: any) {
    ElMessage.error(`无法连接 SKF 服务: ${e?.message || e || '未知错误'}`);
  } finally {
    issueStep.value = '';
  }
}

async function onCertProviderChange() {
  certDevices.value = [];
  certApps.value = [];
  if (!issueForm.provider) return;
  const skf = await getSkfClient();
  certDevices.value = await withTimeout(skf.enumDevice(issueForm.provider), 10000, '获取设备列表超时');
  issueForm.device = certDevices.value[0] || '';
  if (issueForm.device) {
    await onCertDeviceChange();
  }
}

async function onCertDeviceChange() {
  certApps.value = [];
  if (!issueForm.provider || !issueForm.device) return;
  const skf = await getSkfClient();
  certApps.value = await withTimeout(skf.enumApplication(issueForm.provider, issueForm.device), 10000, '获取应用列表超时');
  issueForm.appName = certApps.value[0] || '';
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), timeoutMs);
    promise
      .then(resolve)
      .catch(reject)
      .finally(() => window.clearTimeout(timer));
  });
}

async function copyCert(cert?: string) {
  if (!cert) {
    return;
  }
  await navigator.clipboard.writeText(cert);
  proxy?.$modal.msgSuccess('证书已复制');
}

const resultDownloadFormats: { format: IssuedCertificateFormat; label: string }[] = [
  { format: 'pem', label: 'PEM 证书' },
  { format: 'cer', label: 'CER 证书' },
  { format: 'der', label: 'DER 证书' },
  { format: 'crt', label: 'CRT 证书' },
  { format: 'p7b', label: 'P7B 证书包' }
];

const pfxOpen = ref(false);
const kmcResult = ref<{ id: number | string; serial: string }>();
const canDownloadEncryptionP12 = computed(() =>
  issueResult.value.encCertId != null && kmcResult.value?.id === issueResult.value.encCertId
);
const kmcP12Loading = ref(false);
async function downloadKmcResult() {
  const cert = kmcResult.value;
  if (!cert || kmcP12Loading.value) return;
  const title = canDownloadEncryptionP12.value ? '下载加密证书 P12' : '下载 P12';
  const password = await ElMessageBox.prompt('请设置 P12 文件密码', title, {
    inputType: 'password', inputValidator: value => Boolean(value?.trim()) || '请输入文件密码'
  }).then(result => result.value, () => undefined);
  if (!password || kmcResult.value !== cert) return;
  kmcP12Loading.value = true;
  try {
    const response = await downloadRaIssuedPkcs12(cert.id, password);
    const blob = await certificateDownloadBlob(response, 'application/x-pkcs12', 'RA_CERT_DOWNLOAD_');
    saveResultDownload(blob, `${cert.serial}.p12`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : 'P12 下载失败');
  } finally {
    kmcP12Loading.value = false;
  }
}

async function downloadResultCertificate(
  certId: string | number | undefined, certPem: string | undefined, fileName: string, format: IssuedCertificateFormat | 'pfx'
) {
  if (format === 'pfx') {
    pfxOpen.value = true;
    return;
  }
  if (!certPem) return;
  try {
    let blob: Blob;
    if (format === 'p7b') {
      if (!certId) throw new Error('缺少证书 ID，无法取得完整证书链');
      const response = await downloadRaIssuedChain(certId);
      blob = await certificateDownloadBlob(response, 'application/x-pkcs7-certificates', 'RA_CERT_DOWNLOAD_');
    } else {
      blob = await issuedCertificateBlob(certPem, format);
    }
    saveResultDownload(blob, `${fileName}.${format}`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '证书下载失败');
  }
}

const issuedDates = computed(() => readIssuedCertificateValidity(issueResult.value.cert));

function openIntranetCertLedger(result: Partial<RaCertIssueResult>) {
  if (!result.certId && !result.serialNumber) {
    proxy?.$modal.msgWarning('缺少证书信息，无法录入台账');
    return;
  }
  const location = intranetCertSyncLocation(router, result.certId, result.serialNumber);
  if (!location) return ElMessage.warning('未找到内网证书管理入口');
  router.push(location);
}

const resultZipFormats = ['pem', 'cer', 'der', 'crt'] as const;
const resultZipLoading = ref(false);
const encryptionKeyLoading = ref(false);

async function resultEncryptionKey(certId: string | number) {
  return certificateDownloadBlob(await downloadRaIssuedEncryptionKey(certId), 'application/x-pem-file', 'RA_CERT_DOWNLOAD_');
}

async function downloadResultEncryptionKey() {
  const id = issueResult.value.encCertId;
  if (id == null || encryptionKeyLoading.value) return;
  encryptionKeyLoading.value = true;
  try {
    saveResultDownload(await resultEncryptionKey(id), 'enc.key');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '加密私钥下载失败');
  } finally {
    encryptionKeyLoading.value = false;
  }
}

async function resultPemChain(certId: string | number) {
  return certificateDownloadBlob(await downloadRaIssuedPemChain(certId), 'application/x-pem-file', 'RA_CERT_DOWNLOAD_');
}

async function downloadResultPemChain() {
  const id = issueResult.value.certId;
  if (id == null) return;
  try {
    saveResultDownload(await resultPemChain(id), 'certificate-chain.pem');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '证书链下载失败');
  }
}

async function downloadResultZip(format: typeof resultZipFormats[number]) {
  const { certId, cert, encCertId, encCert, serialNumber } = issueResult.value;
  if (certId == null || !cert || resultZipLoading.value) return;
  resultZipLoading.value = true;
  try {
    const files: Record<string, Blob> = {
      'chain.pem': await resultPemChain(certId),
      [`sign.${format}`]: await issuedCertificateBlob(cert, format)
    };
    if (encCert) files[`enc.${format}`] = await issuedCertificateBlob(encCert, format);
    if (encCertId != null) files['enc.key'] = await resultEncryptionKey(encCertId);
    saveResultDownload(await createIssuedZip(files), `${serialNumber || 'ra-cert'}.zip`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : 'ZIP 打包下载失败');
  } finally {
    resultZipLoading.value = false;
  }
}

function saveResultDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function downloadKeyStore(result: Partial<RaCertIssueResult>) {
  if (!result.fileBase64) {
    return;
  }
  const binary = atob(result.fileBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = result.fileName || `${result.serialNumber || 'ra-cert'}.p12`;
  link.click();
  URL.revokeObjectURL(url);
}

onMounted(() => {
  getList();
});
useRaListRefreshOnReturn(getList);
</script>

<style scoped lang="scss">
:global(.issue-result-dialog) {
  --issue-result-padding: 20px;
  --issue-result-card-padding: 14px;
  --el-dialog-padding-primary: 0px;
  display: flex;
  flex-direction: column;
  max-height: 90dvh;
  margin-bottom: 0;
}

:global(.issue-result-dialog .el-dialog__header) {
  padding: 16px var(--issue-result-padding);
  border-bottom: 1px solid var(--el-border-color-lighter);
}

:global(.issue-result-dialog .el-dialog__body) {
  min-height: 0;
  overflow: auto;
  scrollbar-gutter: stable;
}

:global(.issue-result-dialog .el-dialog__footer) {
  padding: 12px var(--issue-result-padding);
  border-top: 1px solid var(--el-border-color-lighter);
}

.issue-result-body {
  display: grid;
  gap: 16px;
  padding: var(--issue-result-padding);
  min-width: 0;
}

.issue-result-hint {
  --el-alert-bg-color: #f0f7ff;
  --el-color-info: #409eff;
  --el-alert-border-radius-base: 4px;
  color: var(--el-text-color-regular);
  :deep(.el-alert__icon) {
    color: var(--el-color-info);
  }
}

.issue-result-card {
  display: grid;
  gap: 12px;
  min-width: 0;
  padding: var(--issue-result-card-padding);
  border: 1px solid #e1e6ed;
  border-radius: 6px;

  h3 {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  h3 .el-icon {
    color: var(--el-color-primary);
  }
}

.issue-result-info {
  :deep(.el-descriptions__table) {
    table-layout: fixed;
  }

  :deep(.el-descriptions__label) {
    width: 112px;
    background: var(--el-fill-color-light);
    color: var(--el-text-color-regular);
  }

  :deep(.el-descriptions__content) {
    overflow-wrap: anywhere;
  }
}

.issue-result-storage .issue-result-info {
  margin-top: 8px;
}

.issue-result-actions,
.result-footer-downloads {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.issue-result-actions :deep(.el-button) {
  min-height: 32px;
  margin: 0;
  border-radius: 4px;
  font-size: 13px;
}

.issue-result-actions :deep(.el-button .el-icon) {
  font-size: 14px;
}

.issue-result-actions :deep(.el-button [class*='el-icon'] + span) {
  margin-left: 6px;
}

.issue-result-actions .issue-result-primary {
  width: 156px;
}

.issue-result-p12 {
  min-width: 148px;
}

.issue-result-copy,
.issue-result-sync,
.issue-result-key,
.issue-result-close {
  --el-button-hover-bg-color: var(--issue-button-hover-bg);
  --el-button-hover-text-color: var(--el-text-color-primary);
  --el-button-hover-border-color: var(--issue-button-hover-border);
  --el-button-active-bg-color: var(--issue-button-hover-bg);
  --el-button-active-text-color: var(--el-text-color-primary);
  --el-button-active-border-color: var(--issue-button-hover-border);
}

.issue-result-copy {
  min-width: 128px;
  --el-button-bg-color: #f0f5fb;
  --el-button-text-color: #47698f;
  --el-button-border-color: #d5e2f0;
  --issue-button-hover-bg: #e1ecf8;
  --issue-button-hover-border: #aebfd4;
}

.issue-result-sync {
  min-width: 136px;
  --el-button-bg-color: #edf6fa;
  --el-button-text-color: #386b83;
  --el-button-border-color: #cde3ee;
  --issue-button-hover-bg: #deedf4;
  --issue-button-hover-border: #afccd9;
}

.issue-result-key {
  min-width: 128px;
  --el-button-bg-color: #eef2f8;
  --el-button-text-color: #4d6383;
  --el-button-border-color: #d5dfed;
  --issue-button-hover-bg: #e0e8f3;
  --issue-button-hover-border: #b2c2d8;
}

.issue-result-chain {
  min-width: 128px;
}

.issue-result-footer {
  justify-content: flex-end;
}

.result-footer-downloads {
  padding-inline-start: calc(var(--issue-result-card-padding) + 1px);
  margin-inline-end: auto;
}

.issue-result-close {
  min-width: 76px;
  --el-button-bg-color: #f5f7fa;
  --issue-button-hover-bg: #e9edf3;
  --issue-button-hover-border: #c0c4cc;
}

@media (max-width: 520px) {
  :global(.issue-result-dialog) {
    --issue-result-padding: 12px;
    --issue-result-card-padding: 10px;
  }

  .issue-result-info :deep(.el-descriptions__label) {
    width: 66px;
  }
}

.ra-cert-issue-page {
  display: flex;
  flex-direction: column;
  min-width: 0;

  .query-panel {
    margin-bottom: 12px;
    padding: 14px 16px 0;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
  }

  .query-form {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;

    :deep(.el-form-item) {
      margin-right: 20px;
      margin-bottom: 14px;
    }
  }

  .business-type-select {
    width: 160px;
  }

  .keyword-input {
    width: 240px;
  }

  .query-actions {
    margin-left: auto;
    margin-right: 0 !important;
  }

  .list-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 42px;
    gap: 16px;
  }

  .list-heading,
  .toolbar-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .list-title {
    color: var(--el-text-color-primary);
    font-size: 15px;
    font-weight: 600;
  }

  .issue-table {
    width: 100%;

    :deep(.el-table__header th) {
      color: var(--el-text-color-regular);
      font-weight: 600;
      background: var(--el-fill-color-light);
    }

    :deep(.el-table__cell) {
      padding: 9px 0;
    }
  }

  .business-type-cell {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
  }

  .mb16 {
    margin-bottom: 16px;
  }

  .csr-preview {
    max-height: 220px;
    margin: 0;
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-all;
  }

  .issue-step-alert {
    margin-bottom: 12px;
  }

  :global(.cert-issue-dialog) {
    max-width: calc(100vw - 32px);
  }

  :global(.cert-issue-dialog .el-dialog__body) {
    max-height: calc(100vh - 154px);
    overflow: hidden;
    padding: 16px 18px 0;
  }

  :global(.cert-issue-dialog .el-dialog__footer) {
    padding: 12px 18px 16px;
    border-top: 1px solid var(--el-border-color-lighter);
  }

  .issue-form {
    display: flex;
    flex-direction: column;
    max-height: calc(100vh - 190px);
    overflow: hidden;

    :deep(.el-select),
    :deep(.el-date-editor.el-input) {
      width: 100%;
    }

    :deep(.el-form-item) {
      margin-bottom: 14px;
    }
  }

  .issue-section-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
    min-height: 0;
    overflow: auto;
    padding-right: 2px;
  }

  .issue-info-section,
  .subject-section,
  .extension-section {
    grid-column: 1 / -1;
  }

  .issue-info-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0 16px;

    &.compact {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .csr-form-item {
    margin-top: 2px;
  }

  .issue-descriptions {
    :deep(.el-descriptions__label) {
      width: 112px;
      color: var(--el-text-color-secondary);
      font-weight: 500;
    }

    :deep(.el-descriptions__content) {
      color: var(--el-text-color-primary);
      word-break: break-word;
    }
  }

  .issue-top-grid {
    display: grid;
    grid-template-columns: minmax(300px, 0.9fr) minmax(280px, 1fr) minmax(260px, 1fr);
    gap: 12px 16px;
    align-items: start;
    flex: 0 0 auto;
    padding: 12px 14px 2px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
    background: var(--el-fill-color-lighter);
  }

  .issue-type-item {
    :deep(.el-segmented) {
      --el-segmented-item-selected-bg-color: var(--el-color-primary);
      --el-segmented-item-selected-color: var(--el-color-white);
      width: 100%;
    }
  }

  .issue-content-grid {
    display: grid;
    grid-template-columns: minmax(320px, 0.72fr) minmax(0, 1fr);
    gap: 14px;
    min-height: 0;
    margin-top: 14px;
    overflow: hidden;
  }

  .issue-summary-pane,
  .issue-params-pane {
    min-width: 0;
    min-height: 0;
  }

  .issue-params-pane {
    overflow: auto;
    padding-right: 2px;
  }

  .form-section {
    margin-bottom: 0;
    padding: 14px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
    background: var(--el-fill-color-blank);
  }

  .summary-section {
    height: 100%;

    :deep(.el-descriptions__label) {
      width: 112px;
      color: var(--el-text-color-secondary);
      font-weight: 500;
    }

    :deep(.el-descriptions__content) {
      color: var(--el-text-color-primary);
      word-break: break-word;
    }
  }

  .params-section {
    min-height: 100%;
  }

  .subject-scroll-area {
    max-height: 280px;
    overflow: auto;
    padding: 2px 8px 0 0;
  }

  .issue-extension-section {
    margin-top: 14px;
  }

  .section-subtitle {
    display: flex;
    align-items: center;
    min-height: 22px;
    margin: 2px 0 10px;
    color: var(--el-text-color-primary);
    font-size: 13px;
    font-weight: 600;

    &::before {
      display: inline-block;
      width: 3px;
      height: 14px;
      margin-right: 7px;
      border-radius: 2px;
      background: var(--el-color-primary);
      content: '';
    }
  }

  .extension-scroll-area {
    max-height: 320px;
    overflow: auto;
    padding-right: 6px;
  }

  .issue-extension-item {
    padding: 12px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
    background: var(--el-fill-color-extra-light);

    & + .issue-extension-item {
      margin-top: 10px;
    }
  }

  .issue-extension-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 10px;
    color: var(--el-text-color-primary);
    font-size: 13px;
    font-weight: 600;
  }

  .san-row {
    display: flex;
    gap: 8px;
    margin-bottom: 8px;
  }

  .key-usage-checkbox-group {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px 12px;

    :deep(.el-checkbox) {
      margin-right: 0;
      height: 24px;
    }
  }

  .usb-key-tip {
    margin-bottom: 12px;
  }

  .media-subtitle {
    margin-top: 14px;
  }

  .issue-device-row {
    display: flex;
    width: 100%;
    gap: 8px;
  }

  .section-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 24px;
    margin-bottom: 12px;
    color: var(--el-text-color-primary);
    font-size: 15px;
    font-weight: 600;
  }

  .dialog-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .renewal-storage-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin: 18px 0 10px;
    color: var(--el-text-color-primary);
    font-size: 15px;
    font-weight: 600;
  }

  .renewal-target-list {
    display: grid;
    gap: 12px;
  }

  .renewal-target {
    padding: 12px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
  }

  .renewal-target-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 28px;
    margin-bottom: 10px;
    font-weight: 600;
  }

  .renewal-client-confirm {
    margin-top: 4px;
  }

  .renewal-write-target {
    border-color: var(--el-color-primary-light-7);
    background: var(--el-color-primary-light-9);
  }

  .renewal-ra-target {
    border-color: var(--el-color-success-light-7);
    background: var(--el-color-success-light-9);
  }

  @media (max-width: 1200px) {
    .issue-section-grid,
    .issue-info-grid,
    .issue-info-grid.compact {
      grid-template-columns: 1fr;
    }

    .issue-top-grid {
      grid-template-columns: 1fr;
    }

    .issue-content-grid {
      grid-template-columns: 1fr;
      overflow: auto;
    }

    .issue-form {
      overflow: auto;
    }

    .issue-params-pane {
      overflow: visible;
    }
  }

  @media (max-width: 760px) {
    .query-panel {
      padding: 12px 12px 0;
    }

    .query-form {
      display: block;

      :deep(.el-form-item) {
        display: flex;
        margin-right: 0;
      }

      :deep(.el-form-item__content) {
        min-width: 0;
      }
    }

    .business-type-select,
    .keyword-input {
      width: 100%;
    }

    .query-actions {
      margin-left: 0;

      :deep(.el-form-item__content) {
        justify-content: flex-end;
      }
    }

    .list-toolbar {
      align-items: flex-start;
    }

    :global(.cert-issue-dialog .el-dialog__body) {
      max-height: calc(100vh - 132px);
      overflow: auto;
    }

    .key-usage-checkbox-group {
      grid-template-columns: 1fr;
    }

    .san-row {
      flex-wrap: wrap;

      :deep(.el-select) {
        width: 100% !important;
      }
    }
  }
}

:global(.renewal-dialog) {
  max-width: calc(100vw - 32px);
}

:global(.renewal-dialog .el-dialog__body) {
  max-height: calc(100vh - 160px);
  overflow: auto;
}

:global(.cert-issue-dialog) {
  max-width: calc(100vw - 32px);
}

:global(.cert-issue-dialog .el-dialog__header) {
  margin-right: 0;
  padding: 16px 18px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

:global(.cert-issue-dialog .el-dialog__title) {
  color: var(--el-text-color-primary);
  font-size: 17px;
  font-weight: 600;
}

:global(.cert-issue-dialog .el-dialog__body) {
  max-height: calc(100vh - 154px);
  overflow: hidden;
  padding: 16px 18px 0;
}

:global(.cert-issue-dialog .el-dialog__footer) {
  padding: 12px 18px 16px;
  border-top: 1px solid var(--el-border-color-lighter);
}

:global(.cert-issue-dialog .issue-form) {
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 190px);
  overflow: hidden;
}

:global(.cert-issue-dialog .issue-form .el-select),
:global(.cert-issue-dialog .issue-form .el-date-editor.el-input) {
  width: 100%;
}

:global(.cert-issue-dialog .issue-form .el-form-item) {
  margin-bottom: 14px;
}

:global(.cert-issue-dialog .issue-section-grid) {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  min-height: 0;
  overflow: auto;
  padding-right: 2px;
}

:global(.cert-issue-dialog .issue-info-section),
:global(.cert-issue-dialog .subject-section),
:global(.cert-issue-dialog .extension-section) {
  grid-column: 1 / -1;
}

:global(.cert-issue-dialog .issue-validity-grid .issue-validity-limit .el-form-item__label) {
  white-space: nowrap;
}

:global(.cert-issue-dialog .issue-validity-field .el-form-item__error) {
  position: static;
  width: 100%;
  line-height: 1.25;
}

.issue-validity-input {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 76px;
  gap: 8px;
  width: 100%;
}

.issue-validity-input :deep(.el-input-number) {
  width: 100%;
}

:global(.cert-issue-dialog .issue-info-grid) {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0 16px;
}

:global(.cert-issue-dialog .issue-info-grid.compact) {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

:global(.cert-issue-dialog .csr-form-item) {
  margin-top: 2px;
}

:global(.cert-issue-dialog .issue-descriptions .el-descriptions__label) {
  width: 112px;
  color: var(--el-text-color-secondary);
  font-weight: 500;
}

:global(.cert-issue-dialog .issue-descriptions .el-descriptions__content) {
  color: var(--el-text-color-primary);
  word-break: break-word;
}

:global(.cert-issue-dialog .issue-top-grid) {
  display: grid;
  grid-template-columns: minmax(300px, 0.9fr) minmax(280px, 1fr) minmax(260px, 1fr);
  gap: 12px 16px;
  align-items: start;
  flex: 0 0 auto;
  padding: 12px 14px 2px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
}

:global(.cert-issue-dialog .issue-type-item .el-segmented) {
  --el-segmented-item-selected-bg-color: var(--el-color-primary);
  --el-segmented-item-selected-color: var(--el-color-white);
  width: 100%;
}

:global(.cert-issue-dialog .issue-content-grid) {
  display: grid;
  grid-template-columns: minmax(320px, 0.72fr) minmax(0, 1fr);
  gap: 14px;
  min-height: 0;
  margin-top: 14px;
  overflow: hidden;
}

:global(.cert-issue-dialog .issue-summary-pane),
:global(.cert-issue-dialog .issue-params-pane) {
  min-width: 0;
  min-height: 0;
}

:global(.cert-issue-dialog .issue-params-pane) {
  overflow: auto;
  padding-right: 2px;
}

:global(.cert-issue-dialog .form-section) {
  margin-bottom: 0;
  padding: 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-fill-color-blank);
}

:global(.cert-issue-dialog .summary-section) {
  height: 100%;
}

:global(.cert-issue-dialog .summary-section .el-descriptions__label) {
  width: 112px;
  color: var(--el-text-color-secondary);
  font-weight: 500;
}

:global(.cert-issue-dialog .summary-section .el-descriptions__content) {
  color: var(--el-text-color-primary);
  word-break: break-word;
}

:global(.cert-issue-dialog .params-section) {
  min-height: 100%;
}

:global(.cert-issue-dialog .params-section .issue-info-grid) {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

:global(.cert-issue-dialog .dual-cert-alert) {
  margin-bottom: 14px;
}

:global(.cert-issue-dialog .subject-scroll-area) {
  max-height: 280px;
  overflow: auto;
  padding: 2px 8px 0 0;
}

:global(.cert-issue-dialog .issue-extension-section) {
  margin-top: 14px;
}

:global(.cert-issue-dialog .section-subtitle) {
  display: flex;
  align-items: center;
  min-height: 22px;
  margin: 2px 0 10px;
  color: var(--el-text-color-primary);
  font-size: 13px;
  font-weight: 600;
}

:global(.cert-issue-dialog .section-subtitle::before) {
  display: inline-block;
  width: 3px;
  height: 14px;
  margin-right: 7px;
  border-radius: 2px;
  background: var(--el-color-primary);
  content: '';
}

:global(.cert-issue-dialog .extension-scroll-area) {
  max-height: 320px;
  overflow: auto;
  padding-right: 6px;
}

:global(.cert-issue-dialog .issue-extension-item) {
  padding: 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-fill-color-extra-light);
}

:global(.cert-issue-dialog .issue-extension-item + .issue-extension-item) {
  margin-top: 10px;
}

:global(.cert-issue-dialog .issue-extension-title) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
  color: var(--el-text-color-primary);
  font-size: 13px;
  font-weight: 600;
}

:global(.cert-issue-dialog .san-type-select) {
  width: 150px;
  flex: 0 0 150px;
}

:global(.cert-issue-dialog .san-row) {
  display: flex;
  gap: 8px;
  margin-bottom: 8px;
}

:global(.cert-issue-dialog .key-usage-checkbox-group) {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px 12px;
}

:global(.cert-issue-dialog .key-usage-checkbox-group .el-checkbox) {
  margin-right: 0;
  height: 24px;
}

:global(.cert-issue-dialog .usb-key-tip) {
  margin-bottom: 12px;
}

:global(.cert-issue-dialog .media-subtitle) {
  margin-top: 14px;
}

:global(.cert-issue-dialog .issue-device-row) {
  display: flex;
  width: 100%;
  gap: 8px;
}

:global(.cert-issue-dialog .section-title) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 24px;
  margin-bottom: 12px;
  color: var(--el-text-color-primary);
  font-size: 15px;
  font-weight: 600;
}

:global(.cert-issue-dialog .dialog-footer) {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

@media (max-width: 1200px) {
  :global(.cert-issue-dialog .issue-section-grid),
  :global(.cert-issue-dialog .issue-info-grid),
  :global(.cert-issue-dialog .issue-info-grid.compact) {
    grid-template-columns: 1fr;
  }

  :global(.cert-issue-dialog .issue-top-grid),
  :global(.cert-issue-dialog .issue-content-grid) {
    grid-template-columns: 1fr;
  }

  :global(.cert-issue-dialog .issue-content-grid),
  :global(.cert-issue-dialog .issue-form) {
    overflow: auto;
  }

  :global(.cert-issue-dialog .issue-params-pane) {
    overflow: visible;
  }
}

@media (max-width: 760px) {
  :global(.cert-issue-dialog .params-section .issue-info-grid) {
    grid-template-columns: 1fr;
  }

  :global(.cert-issue-dialog .issue-info-grid.compact) {
    height: auto;
  }

  :global(.cert-issue-dialog .el-dialog__body) {
    max-height: calc(100vh - 132px);
    overflow: auto;
  }

  :global(.cert-issue-dialog .key-usage-checkbox-group) {
    grid-template-columns: 1fr;
  }

  :global(.cert-issue-dialog .san-row) {
    flex-wrap: wrap;
  }

  :global(.cert-issue-dialog .san-row .el-select) {
    flex-basis: 100%;
    width: 100% !important;
  }
}
</style>
