import type { BusinessDeliveryLog } from '@/api/ra/businessNoticeSettings';

export interface BusinessAuditTimelineEntry {
  id: string | number;
  time?: string;
  text: string;
  color: 'success' | 'danger' | 'primary' | 'info';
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
      const time = group.map(row => row.eventTime || row.timelineTime || row.sendTime || row.time)
        .filter(Boolean).sort((left, right) => timeKey(left).localeCompare(timeKey(right)))[0];
      const duplicateOwner = group.some(row => row.skipReason === 'SAME_PERSON');
      const visible = group.filter(row => row.skipReason !== 'SAME_PERSON');
      const results = visible.map(row => row.status);
      const color: 'warning' | 'danger' | 'success' | 'info' = results.includes(2) ? (results.includes(1) ? 'warning' : 'danger')
        : results.includes(4) ? 'warning' : results.length && results.every(status => status === 1) ? 'success' : 'info';
      const roles = ['owner', 'admin', 'other'].map(role => {
        const deliveries = visible.filter(row => (row.role === 'owner' || row.role === 'admin' ? row.role : 'other') === role);
        const channels = Array.from(new Set(deliveries.map(row => row.channel))).map(channel => ({
          channel, rows: deliveries.filter(row => row.channel === channel)
        }));
        return { role, channels, duplicateOwner: role === 'owner' && duplicateOwner };
      }).filter(role => role.channels.length || role.duplicateOwner);
      return { key: `notice:${key}`, kind: 'notice' as const, time, stage: approvalNoticeStage(notice), notice, roles, color };
    })
  ];
  return entries.sort((left, right) => timeKey(right.time).localeCompare(timeKey(left.time)));
}

const timeKey = (time?: string) => time?.replace(' ', 'T') || '';

function approvalNoticeStage(notice: BusinessDeliveryLog) {
  if (notice.category === 'APPROVAL_PENDING') return '提交审核';
  if (notice.category === 'APPROVAL_RESULT') {
    if (notice.approvalStatus === 'APPROVED') return '审核通过';
    if (notice.approvalStatus === 'REJECTED') return '审核驳回';
    return '审核完成';
  }
  return '';
}
