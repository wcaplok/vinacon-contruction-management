import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { AllowedAction, Blocker, TaskCardDto, TimelineItem } from '@vinacon/shared';
import { ACCOUNT_STATUS_LABEL, PROJECT_STATUS_LABEL, TASK_ACTION_RULES, TASK_STATUSES } from '@vinacon/shared';
import { Button } from '../../src/ui/Button';
import { ConfirmDialog } from '../../src/ui/ConfirmDialog';
import { DataTable, type DataColumn } from '../../src/ui/DataTable';
import { DateField } from '../../src/ui/DateField';
import { Field } from '../../src/ui/Field';
import { NetworkStrip } from '../../src/ui/NetworkStrip';
import { NumberField } from '../../src/ui/NumberField';
import { ProjectPicker } from '../../src/ui/ProjectPicker';
import { RefusalDialog } from '../../src/ui/RefusalDialog';
import { SelectField } from '../../src/ui/SelectField';
import { StatusChip } from '../../src/ui/StatusChip';
import { TaskActions } from '../../src/ui/TaskActions';
import { TaskCard } from '../../src/ui/TaskCard';
import { TaskStatusChip } from '../../src/ui/TaskStatusChip';
import { Timeline } from '../../src/ui/Timeline';
import { WarningChips } from '../../src/ui/WarningChips';
import { color, font } from '../../src/ui/theme';

const sampleTask: TaskCardDto = {
  id: 1,
  code: 'CV-MAU-001',
  name: 'Công việc minh họa thành phần',
  areaId: 1,
  areaCode: 'KV-01',
  areaName: 'Khu vực minh họa',
  sectionId: 1,
  workTypeId: 1,
  crewId: 1,
  crewName: 'Tổ minh họa',
  status: TASK_STATUSES[0],
  plannedStartDate: '2026-10-20',
  effectiveDueDate: '2026-10-24',
  dueDate: '2026-10-24',
  suspendedDays: 0,
  progressStep: null,
  cumulativeQuantity: 2.5,
  plannedQuantity: 4.2,
  unit: 'tấn',
  warnings: { dueSoon: true, overdue: false, blockingIssue: null, attention: [] },
  firstDefect: null,
  suspendReason: null,
  cardNote: null,
};

const sampleRule = TASK_ACTION_RULES[0]!;
const sampleAction: AllowedAction = {
  action: sampleRule.action,
  label: sampleRule.label,
  command: sampleRule.command,
  screen: sampleRule.screen ?? null,
  primary: true,
  enabled: true,
  disabledReason: null,
  blockers: [],
};

const sampleTimeline: TimelineItem[] = [{
  at: '2026-10-23T03:00:00.000Z',
  deviceTime: '2026-10-23T02:58:00.000Z',
  receivedAt: '2026-10-23T03:00:00.000Z',
  actorName: 'Người dùng minh họa',
  actorRole: null,
  kind: 'PROGRESS',
  title: 'Đã ghi nhận tiến độ',
  reason: null,
  refId: 1,
}];

const sampleBlockers: Blocker[] = [{
  kind: 'MISSING_CHECKLIST',
  refId: 1,
  description: 'Còn mục kiểm tra bắt buộc chưa đạt.',
  todo: 'Mở danh sách kiểm tra.',
  screen: 'MH-M03',
}];

interface SampleAccount {
  name: string;
  status: string;
}

const sampleAccounts: SampleAccount[] = [{ name: 'Tài khoản minh họa', status: ACCOUNT_STATUS_LABEL.ACTIVE }];
const accountColumns: DataColumn<SampleAccount>[] = [
  { key: 'name', label: 'Họ và tên', render: (row) => <Text>{row.name}</Text> },
  { key: 'status', label: 'Trạng thái', render: (row) => <StatusChip label={row.status} colorName="green" /> },
];

export default function ComponentShowcaseScreen() {
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [refusalVisible, setRefusalVisible] = useState(false);
  const [selectedProjectStatus, setSelectedProjectStatus] = useState(Object.keys(PROJECT_STATUS_LABEL)[0] ?? '');
  const [sampleDate, setSampleDate] = useState('2026-10-23');
  const [sampleNumber, setSampleNumber] = useState('4,2');
  const [sampleName, setSampleName] = useState('');

  if (!__DEV__) return null;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.heading}>
        <Text style={styles.title}>Trưng bày thành phần giao diện</Text>
        <Text style={styles.note}>Chỉ dùng trong bản phát triển. Dữ liệu trên trang này là dữ liệu minh họa.</Text>
      </View>

      <Section title="Nền tảng giao diện">
        <Text style={styles.body}>Màu chính {color.primary} · chữ {color.text} · chạm tối thiểu {font.mobile.body} sp</Text>
        <Button label="Nút chính" onPress={() => undefined} />
        <Button kind="secondary" label="Nút phụ" onPress={() => undefined} />
        <Button kind="disabled" label="Nút khóa" disabled onPress={() => undefined} />
      </Section>

      <Section title="TP-01 · Trạng thái Công việc">
        <View style={styles.row}>{TASK_STATUSES.map((status) => <TaskStatusChip key={status} status={status} />)}</View>
      </Section>

      <Section title="TP-02 · Trạng thái">
        <StatusChip label={ACCOUNT_STATUS_LABEL.ACTIVE} colorName="green" />
        {Object.entries(PROJECT_STATUS_LABEL).map(([status, label]) => <StatusChip key={status} label={`Dự án: ${label}`} colorName="blue" />)}
      </Section>

      <Section title="TP-03 · Thẻ Công việc và hành động">
        <TaskCard task={{ ...sampleTask, actions: [sampleAction] }} onAction={() => undefined} />
        <TaskActions actions={[sampleAction]} onAction={() => undefined} />
      </Section>

      <Section title="TP-04 · Xác nhận">
        <Button kind="secondary" label="Mở hộp xác nhận" onPress={() => setConfirmVisible(true)} />
        <ConfirmDialog visible={confirmVisible} title="Xác nhận thao tác" message="Nội dung minh họa hộp xác nhận." requireReason onCancel={() => setConfirmVisible(false)} onConfirm={() => setConfirmVisible(false)} />
      </Section>

      <Section title="TP-05 · Từ chối thao tác">
        <Button kind="secondary" label="Mở hộp từ chối" onPress={() => setRefusalVisible(true)} />
        <RefusalDialog visible={refusalVisible} message="Thao tác chưa đủ điều kiện." blockers={sampleBlockers} onClose={() => setRefusalVisible(false)} />
      </Section>

      <Section title="TP-06 · Kết nối và hàng chờ">
        <NetworkStrip />
        <Text style={styles.body}>Dải trạng thái hiển thị khi mất kết nối hoặc còn mục chờ gửi.</Text>
      </Section>

      <Section title="TP-07 · Dòng thời gian">
        <Timeline items={sampleTimeline} />
      </Section>

      <Section title="TP-08 · Cảnh báo">
        <WarningChips warnings={{ dueSoon: true, overdue: false, blockingIssue: { content: 'Vướng mắc minh họa', daysOpen: 2 }, attention: [] }} />
      </Section>

      <Section title="TP-09 · Chọn dự án">
        <ProjectPicker />
      </Section>

      <Section title="TP-10 · Bảng dữ liệu">
        <DataTable columns={accountColumns} rows={sampleAccounts} onRowPress={() => undefined} />
        <DataTable columns={accountColumns} rows={[]} />
      </Section>

      <Section title="TP-11 · Trường biểu mẫu">
        <Field label="Họ và tên" required value={sampleName} onChangeText={setSampleName} placeholder="Nhập họ và tên" />
        <Field label="Trường có lỗi" value="" error="Nội dung minh họa lỗi nhập." onChangeText={() => undefined} />
        <SelectField label="Trạng thái dự án" value={selectedProjectStatus} options={Object.entries(PROJECT_STATUS_LABEL).map(([value, label]) => ({ value, label }))} onChange={setSelectedProjectStatus} />
        <DateField label="Ngày" value={sampleDate} onChangeText={setSampleDate} />
        <NumberField label="Khối lượng" value={sampleNumber} onChangeText={setSampleNumber} />
      </Section>
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: 16, padding: 24, backgroundColor: color.bgMuted },
  heading: { gap: 8, paddingBottom: 8 },
  title: { color: color.text, fontSize: font.web.title, fontWeight: '700' },
  note: { color: color.textMuted, fontSize: font.web.body },
  section: { gap: 12, padding: 20, borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.bg },
  sectionTitle: { color: color.text, fontSize: font.web.subtitle, fontWeight: '700' },
  body: { color: color.text, fontSize: font.web.body },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
