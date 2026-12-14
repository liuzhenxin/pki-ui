import type { BusinessDeliveryLog } from '@/api/ra/businessNoticeSettings';
import type { PublicCertAuditLog } from '@/api/ra/publicCert';

export interface BusinessAuditTimelineEntry {
  id: string | number;
  time?: string;
  certificateId?: string | number;
  action?: string;
  text: string;
  color: 'success' | 'danger' | 'primary' | 'info';
}

const auditLabels: Record<string, string> = {
  CREATE: '创建',
  UPDATE: '修改',
  SUBMIT: '提交审核',
  APPROVE: '审核通过',
  REJECT: '审核驳回',
  ATTACHMENT: '附件',
  ARCHIVE: '归档',
  SUPERSEDE: '替换台账版本'
};

const compareIds = (left: string | number, right: string | number) => {
  const a = String(left);
  const b = String(right);
  return a.length - b.length || a.localeCompare(b);
};

export function publicCertAuditTimeline(logs: PublicCertAuditLog[]): BusinessAuditTimelineEntry[] {
  const previous = new Map<string, PublicCertAuditLog>();
  const merged = new Map<string, string>();
  const hidden = new Set<string>();
  for (const log of [...logs].sort((a, b) => compareIds(a.id, b.id))) {
    if (log.certificateId == null || log.action === 'ATTACHMENT') continue;
    const certificate = String(log.certificateId);
    const prior = previous.get(certificate);
    const combinedSubmit = log.comment === '新增证书录入' || log.comment === '修改录入证书信息';
    if (
      log.action === 'SUBMIT' &&
      prior &&
      prior.operatorName === log.operatorName &&
      (combinedSubmit || (log.createTime && timeKey(prior.createTime) === timeKey(log.createTime)))
    ) {
      const creation = prior.action === 'CREATE' && !prior.revision;
      if (prior.action === 'UPDATE' || (prior.action === 'CREATE' && prior.comment === '新增证书录入')) {
        hidden.add(String(prior.id));
        merged.set(String(log.id), creation ? '创建并提交审核：新增证书录入' : '修改并提交审核：修改录入证书信息');
      }
    }
    previous.set(certificate, log);
  }
  return logs
    .filter((log) => !hidden.has(String(log.id)))
    .map((log) => {
      const actionLabel = log.revision && log.action === 'CREATE' ? auditLabels.UPDATE : auditLabels[log.action] || log.action;
      const comment = log.revision && log.action === 'CREATE' ? '修改录入证书信息' : log.comment;
      return {
        id: log.id,
        time: log.createTime,
        certificateId: log.certificateId,
        action: log.action,
        text: `${log.operatorName || '-'} ${merged.get(String(log.id)) || `${actionLabel}：${comment || '-'}`}`,
        color: log.action === 'APPROVE' ? 'success' : log.action === 'REJECT' ? 'danger' : log.action === 'SUBMIT' ? 'primary' : 'info'
      };
    });
}

export function mergeBusinessNoticeTimeline(audits: BusinessAuditTimelineEntry[], notices: BusinessDeliveryLog[]) {
  const groups = new Map<string, BusinessDeliveryLog[]>();
  for (const notice of notices) {
    const key = notice.eventId || String(notice.id);
    const group = groups.get(key);
    if (group) group.push(notice);
    else groups.set(key, [notice]);
  }
  const entries = [
    ...audits.map((audit) => ({ key: `audit:${audit.id}`, kind: 'audit' as const, time: audit.time, audit })),
    ...Array.from(groups, ([key, group]) => {
      const notice = group[0];
      const time = group
        .map((row) => row.eventTime || row.timelineTime || row.sendTime || row.time)
        .filter(Boolean)
        .sort((left, right) => timeKey(left).localeCompare(timeKey(right)))[0];
      const duplicateOwner = group.some((row) => row.duplicateOwner || row.skipReason === 'SAME_PERSON');
      const visible = group.filter((row) => row.skipReason !== 'SAME_PERSON');
      const results = visible.map((row) => row.status);
      const color: 'warning' | 'danger' | 'success' | 'info' = results.includes(2)
        ? results.includes(1)
          ? 'warning'
          : 'danger'
        : results.includes(4)
          ? 'warning'
          : results.length && results.every((status) => status === 1)
            ? 'success'
            : 'info';
      const roles = ['owner', 'admin', 'other']
        .map((role) => {
          const deliveries = visible.filter((row) => (row.role === 'owner' || row.role === 'admin' ? row.role : 'other') === role);
          const channels = Array.from(new Set(deliveries.map((row) => row.channel))).map((channel) => ({
            channel,
            rows: deliveries.filter((row) => row.channel === channel)
          }));
          return { role, channels, duplicateOwner: role === 'owner' && duplicateOwner };
        })
        .filter((role) => role.channels.length || role.duplicateOwner);
      return { key: `notice:${key}`, kind: 'notice' as const, time, stage: approvalNoticeStage(notice), notice, roles, color };
    })
  ];
  const auditById = new Map(audits.map((audit) => [String(audit.id), audit]));
  const legacyAudits = new Map<string, BusinessAuditTimelineEntry[]>();
  for (const audit of audits) {
    if (audit.certificateId == null || !audit.action) continue;
    const key = approvalKey(audit.certificateId, audit.action, audit.time);
    const candidates = legacyAudits.get(key) || [];
    candidates.push(audit);
    legacyAudits.set(key, candidates);
  }
  const legacyNotices = new Map<string, (typeof entries)[number][]>();
  const anchors = new Map<string, BusinessAuditTimelineEntry>();
  const anchoredIds = new Set<string>();
  for (const entry of entries) {
    if (entry.kind !== 'notice' || !entry.stage) continue;
    const explicit = entry.notice.approvalAuditId && auditById.get(entry.notice.approvalAuditId);
    if (explicit) {
      anchors.set(entry.key, explicit);
      anchoredIds.add(String(explicit.id));
    } else {
      const action = entry.notice.category === 'APPROVAL_PENDING' ? 'SUBMIT' : entry.notice.approvalStatus === 'REJECTED' ? 'REJECT' : 'APPROVE';
      const key = approvalKey(entry.notice.certificateId, action, entry.time);
      const candidates = legacyNotices.get(key) || [];
      candidates.push(entry);
      legacyNotices.set(key, candidates);
    }
  }
  for (const [key, candidates] of legacyNotices) {
    const matching = legacyAudits.get(key)?.filter((audit) => !anchoredIds.has(String(audit.id)));
    if (matching?.length !== candidates.length) continue;
    matching.sort((a, b) => compareIds(a.id, b.id));
    candidates.sort((a, b) => compareIds(a.kind === 'notice' ? a.notice.id : a.audit.id, b.kind === 'notice' ? b.notice.id : b.audit.id));
    candidates.forEach((entry, index) => anchors.set(entry.key, matching[index]));
  }
  const positions = new Map(
    entries.map((entry) => {
      const anchor = entry.kind === 'audit' ? entry.audit : anchors.get(entry.key);
      const time = timeKey(entry.time);
      const anchorTime = timeKey(anchor?.time);
      return [entry.key, { time: time < anchorTime ? anchorTime : time, auditId: anchor?.id }];
    })
  );
  return entries.sort((left, right) => {
    const a = positions.get(left.key)!;
    const b = positions.get(right.key)!;
    if (a.time !== b.time) return b.time.localeCompare(a.time);
    if (a.auditId == null || b.auditId == null) return Number(a.auditId != null) - Number(b.auditId != null);
    return compareIds(b.auditId, a.auditId) || Number(right.kind === 'notice') - Number(left.kind === 'notice');
  });
}

const timeKey = (time?: string) => time?.replace(' ', 'T').replace(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})$/, '$1:00') || '';
const approvalKey = (certificate: number | string, action: string, time?: string) => `${certificate}:${action}:${timeKey(time).slice(0, 19)}`;

function approvalNoticeStage(notice: BusinessDeliveryLog) {
  if (notice.category === 'APPROVAL_PENDING') return '提交审核';
  if (notice.category === 'APPROVAL_RESULT') {
    if (notice.approvalStatus === 'APPROVED') return '审核通过';
    if (notice.approvalStatus === 'REJECTED') return '审核驳回';
    return '审核完成';
  }
  return '';
}
