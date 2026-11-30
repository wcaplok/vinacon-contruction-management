// MH-W05 Lịch sử thay đổi (Web)
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SCREENS } from '@vinacon/shared';
import { z } from 'zod';
import { useQ } from '../../src/api/hooks';
import { fmtDateTime } from '../../src/format';
import { useSession } from '../../src/session';
import { DataTable, type DataColumn } from '../../src/ui/DataTable';
import type { TableSort } from '../../src/ui/table-sort';
import { DateField } from '../../src/ui/DateField';
import { SelectField, type SelectOption } from '../../src/ui/SelectField';
import { color, font } from '../../src/ui/theme';

export const SCREEN = SCREENS.find((screen) => screen.code === 'MH-W05')!;

const changeSchema = z.object({
  field: z.string(),
  fieldLabel: z.string(),
  old: z.string().nullable(),
  new: z.string().nullable(),
});
const auditRowSchema = z.object({
  id: z.number(),
  occurredAt: z.string(),
  deviceTime: z.string().nullable(),
  actorId: z.number().nullable(),
  actorName: z.string(),
  actorRole: z.string().nullable(),
  actorRoleLabel: z.string(),
  action: z.string(),
  actionLabel: z.string(),
  objectType: z.string(),
  objectTypeLabel: z.string(),
  objectId: z.string(),
  objectName: z.string().nullable(),
  projectId: z.number().nullable(),
  changes: z.array(changeSchema),
  reason: z.string().nullable(),
});
const auditPageSchema = z.object({
  items: z.array(auditRowSchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  filterOptions: z.object({
    actors: z.array(z.object({ id: z.number(), label: z.string() })),
    actions: z.array(z.object({ value: z.string(), label: z.string() })),
    objectTypes: z.array(z.object({ value: z.string(), label: z.string() })),
  }),
});
const projectListSchema = z.array(z.object({ id: z.number(), code: z.string(), name: z.string() }));
type AuditRow = z.infer<typeof auditRowSchema>;
type AuditFilterOptions = z.infer<typeof auditPageSchema>['filterOptions'];

const PAGE_SIZE = 10;
const ALL_OPTION: SelectOption = { value: '', label: 'Tất cả' };
const EMPTY_FILTER_OPTIONS: AuditFilterOptions = { actors: [], actions: [], objectTypes: [] };

export default function AuditLogScreen() {
  const { me, selectedProjectId } = useSession();
  const [adminProjectFilter, setAdminProjectFilter] = useState('');
  const [objectType, setObjectType] = useState('');
  const [actorId, setActorId] = useState('');
  const [action, setAction] = useState('');
  const [fromText, setFromText] = useState('');
  const [toText, setToText] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<TableSort | null>(null);
  const [detail, setDetail] = useState<AuditRow | null>(null);

  const isCompanyMode = Boolean(me?.isAdmin);
  const projectsQuery = useQ('PROJECTS', {}, { enabled: isCompanyMode });
  const parsedProjects = projectListSchema.safeParse(projectsQuery.data);
  const projects = parsedProjects.success ? parsedProjects.data : [];
  const selectedProject = me?.projects.find((project) => project.id === selectedProjectId);
  const canViewProjectHistory = Boolean(selectedProject?.roles.some((role) => role === 'PROJECT_MANAGER' || role === 'COORDINATOR'));
  const canView = isCompanyMode || canViewProjectHistory;
  const projectId = isCompanyMode
    ? adminProjectFilter ? Number(adminProjectFilter) : undefined
    : selectedProjectId ?? undefined;
  const filterOptionsScope = isCompanyMode
    ? projectId === undefined ? 'company' : `project:admin:${projectId}`
    : `project:${projectId ?? 'none'}:${selectedProject?.roles.join(',') ?? ''}`;
  const from = parseVietnameseDate(fromText);
  const to = parseVietnameseDate(toText);
  const dateRangeError = getDateRangeError(fromText, toText, from, to);

  const queryParams = useMemo(() => ({
    ...(projectId === undefined ? {} : { projectId }),
    ...(objectType ? { objectType } : {}),
    ...(actorId ? { actorId: Number(actorId) } : {}),
    ...(action ? { action } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    page,
    pageSize: PAGE_SIZE,
  }), [projectId, objectType, actorId, action, from, to, page]);

  const auditQuery = useQ('AUDIT_LOG', queryParams, {
    allPages: sort !== null,
    enabled: canView && (isCompanyMode || Number.isSafeInteger(projectId)) && !dateRangeError,
  });
  const parsed = auditPageSchema.safeParse(auditQuery.data);
  const data = parsed.success ? parsed.data : null;
  const filterOptionsRef = useRef<{ scope: string; options: AuditFilterOptions } | null>(null);
  useEffect(() => {
    if (data) filterOptionsRef.current = { scope: filterOptionsScope, options: data.filterOptions };
  }, [data, filterOptionsScope]);
  const filterOptions = data?.filterOptions ?? (
    filterOptionsRef.current?.scope === filterOptionsScope
      ? filterOptionsRef.current.options
      : EMPTY_FILTER_OPTIONS
  );
  const rows = data?.items ?? [];

  const objectTypeOptions = useMemo(() => [ALL_OPTION, ...filterOptions.objectTypes], [filterOptions.objectTypes]);
  const actorOptions = useMemo(() => [ALL_OPTION, ...filterOptions.actors.map((actor) => ({ value: String(actor.id), label: actor.label }))], [filterOptions.actors]);
  const actionOptions = useMemo(() => [ALL_OPTION, ...filterOptions.actions], [filterOptions.actions]);

  const columns: DataColumn<AuditRow>[] = [
    {
      key: 'occurredAt', label: 'Thời điểm', width: 156,
      sortValue: (row) => Date.parse(row.occurredAt),
      render: (row) => (
        <Text numberOfLines={1} accessibilityLabel={fullTimeLabel(row)} style={styles.cellText}>
          {fmtDateTime(row.occurredAt)}
        </Text>
      ),
    },
    {
      key: 'actor', label: 'Người', width: 170,
      sortValue: (row) => row.actorName,
      render: (row) => <Text numberOfLines={1} style={styles.cellText}>{row.actorRoleLabel === 'Hệ thống' ? row.actorName : `${row.actorName} · ${row.actorRoleLabel}`}</Text>,
    },
    { key: 'action', label: 'Thao tác', width: 118, sortValue: (row) => row.actionLabel, render: (row) => <Text numberOfLines={1} style={styles.cellText}>{row.actionLabel}</Text> },
    {
      key: 'object', label: 'Đối tượng', width: 144,
      sortValue: (row) => `${row.objectTypeLabel} ${row.objectName ?? row.objectId}`,
      render: (row) => <Text numberOfLines={1} style={styles.cellText}>{`${row.objectTypeLabel} ${row.objectName ?? row.objectId}`}</Text>,
    },
    {
      key: 'field', label: 'Trường', width: 100,
      sortValue: (row) => row.changes[0]?.fieldLabel,
      render: (row) => <Text numberOfLines={1} style={styles.cellText}>{row.changes.length > 1 ? `${row.changes.length} trường` : row.changes[0]?.fieldLabel ?? '—'}</Text>,
    },
    {
      key: 'values', label: 'Giá trị cũ → mới', width: 188,
      sortValue: (row) => row.changes.length === 1 && row.changes[0] ? formatChange(row.changes[0]) : null,
      render: (row) => (
        <Text style={row.changes.length > 1 ? styles.detailLink : styles.cellText}>
          {row.changes.length > 1 ? 'Xem chi tiết' : row.changes[0] ? formatChange(row.changes[0]) : '—'}
        </Text>
      ),
    },
    { key: 'reason', label: 'Lý do', width: 140, sortValue: (row) => row.reason, render: (row) => <Text numberOfLines={1} style={styles.cellText}>{row.reason || '—'}</Text> },
  ];

  function setFilter(setter: (value: string) => void, value: string) {
    setter(value);
    setPage(1);
  }

  if (!me) return null;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>{SCREEN.name}</Text>

      {canView ? (
        <>
          <View style={styles.filterRow}>
            {isCompanyMode ? (
              <View style={styles.filterField}>
                <SelectField
                  label="Dự án"
                  value={adminProjectFilter}
                  options={[
                    { value: '', label: 'Lịch sử cấp công ty' },
                    ...projects.map((project) => ({ value: String(project.id), label: `${project.code} · ${project.name}` })),
                  ]}
                  allOptionValue=""
                  searchable
                  onChange={(value) => setFilter(setAdminProjectFilter, value)}
                  labelStyle={styles.filterLabel}
                  valueStyle={styles.filterValue}
                  style={styles.selectInput}
                />
              </View>
            ) : null}
            <View style={styles.filterField}>
              <SelectField
                label="Đối tượng"
                value={objectType}
                options={objectTypeOptions} allOptionValue=""
                searchable
                onChange={(value) => setFilter(setObjectType, value)}
                labelStyle={styles.filterLabel}
                valueStyle={styles.filterValue}
                style={styles.selectInput}
              />
            </View>
            <View style={styles.filterField}>
              <SelectField
                label="Người thao tác"
                value={actorId}
                options={actorOptions} allOptionValue=""
                searchable
                onChange={(value) => setFilter(setActorId, value)}
                labelStyle={styles.filterLabel}
                valueStyle={styles.filterValue}
                style={styles.selectInput}
              />
            </View>
            <View style={styles.filterField}>
              <SelectField
                label="Loại thao tác"
                value={action}
                options={actionOptions} allOptionValue=""
                searchable
                onChange={(value) => setFilter(setAction, value)}
                labelStyle={styles.filterLabel}
                valueStyle={styles.filterValue}
                style={styles.selectInput}
              />
            </View>
            <View style={styles.filterField}>
              <DateField
                label="Từ ngày"
                value={fromText}
                onChangeText={(value) => setFilter(setFromText, value)}
                placeholder="dd/mm/yyyy"
                size="compact"
                editable
                style={styles.dateField}
              />
            </View>
            <View style={styles.filterField}>
              <DateField
                label="Đến ngày"
                value={toText}
                onChangeText={(value) => setFilter(setToText, value)}
                placeholder="dd/mm/yyyy"
                size="compact"
                editable
                style={styles.dateField}
              />
            </View>
          </View>

          {dateRangeError ? <Text accessibilityRole="alert" style={styles.error}>{dateRangeError}</Text> : null}
          {projectsQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{projectsQuery.error instanceof Error ? projectsQuery.error.message : 'Không tải được danh sách dự án.'}</Text> : null}
          {auditQuery.error ? <Text accessibilityRole="alert" style={styles.error}>{auditQuery.error instanceof Error ? auditQuery.error.message : 'Không tải được Lịch sử thay đổi.'}</Text> : null}
          {auditQuery.isLoading ? <View style={styles.loading}><ActivityIndicator color={color.primary} /><Text style={styles.loadingText}>Đang tải Lịch sử thay đổi…</Text></View> : null}
          {!auditQuery.isLoading && auditQuery.data && !data ? <Text accessibilityRole="alert" style={styles.error}>Dữ liệu Lịch sử thay đổi không đúng định dạng.</Text> : null}

          <DataTable<AuditRow>
            columns={columns}
            rows={rows}
            sorting={{ value: sort, onChange: (next) => { setSort(next); setPage(1); } }}
            pagination={sort ? { page, pageSize: PAGE_SIZE } : undefined}
            onRowPress={(row: AuditRow) => setDetail(row)}
            tableWidth={columns.reduce((width, column) => width + (column.width ?? 120), 0)}
            getRowKey={(row) => row.id}
            emptyLabel="Chưa có lịch sử thay đổi trong phạm vi đã chọn."
          />

          <Modal visible={detail !== null} transparent onRequestClose={() => setDetail(null)}>
            <View style={styles.overlay}>
              {detail ? (
                <View style={styles.dialog} accessibilityViewIsModal>
                  <Text accessibilityRole="header" style={styles.title}>Chi tiết thay đổi</Text>
                  <ScrollView>
                    <Text style={styles.cellText}>{fullTimeLabel(detail)}</Text>
                    <Text style={styles.cellText}>{detail.actorName} · {detail.actorRoleLabel}</Text>
                    <Text style={styles.cellText}>{detail.actionLabel} · {detail.objectTypeLabel} {detail.objectName ?? detail.objectId}</Text>
                    <Text style={styles.cellText}>Lý do · {detail.reason || '—'}</Text>
                    {detail.changes.map((change) => (
                      <View key={change.field} style={styles.change}>
                        <Text style={styles.filterLabel}>{change.fieldLabel}</Text>
                        <Text style={styles.cellText}>{formatChange(change)}</Text>
                      </View>
                    ))}
                  </ScrollView>
                  <Pressable accessibilityRole="button" onPress={() => setDetail(null)} style={styles.close}>
                    <Text style={styles.filterLabel}>Đóng</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          </Modal>

          {data ? (
            <View style={styles.pagination}>
              <Text style={styles.paginationText}>{pageRange(data.total, page, PAGE_SIZE)}</Text>
              <Pressable accessibilityRole="button" disabled={page <= 1} onPress={() => setPage((current) => Math.max(1, current - 1))}>
                <Text style={[styles.paginationText, page <= 1 && styles.paginationDisabled]}>‹ Trước</Text>
              </Pressable>
              <Text style={styles.paginationText}>Trang {page}</Text>
              <Pressable accessibilityRole="button" disabled={page >= Math.ceil(data.total / PAGE_SIZE)} onPress={() => setPage((current) => current + 1)}>
                <Text style={[styles.paginationText, page >= Math.ceil(data.total / PAGE_SIZE) && styles.paginationDisabled]}>Sau ›</Text>
              </Pressable>
            </View>
          ) : null}

          <Text style={styles.note}>Lịch sử chỉ xem; không có Sửa, Xóa, kể cả với Quản trị viên. Mật khẩu không bao giờ hiện.</Text>
        </>
      ) : (
        <Text style={styles.emptyMessage}>
          {selectedProjectId ? 'Bạn không có quyền xem Lịch sử thay đổi của dự án này.' : 'Chọn dự án để xem Lịch sử thay đổi.'}
        </Text>
      )}
    </ScrollView>
  );
}

function parseVietnameseDate(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (!match) return undefined;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getDateRangeError(fromText: string, toText: string, from?: string, to?: string): string | null {
  if ((fromText.trim() && !from) || (toText.trim() && !to)) return 'Nhập ngày hợp lệ theo định dạng dd/mm/yyyy.';
  if (from && to && from > to) return 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.';
  return null;
}

function pageRange(total: number, page: number, pageSize: number): string {
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  return `${start}–${Math.min(page * pageSize, total)} trên ${total}`;
}

function formatChange(change: AuditRow['changes'][number]): string {
  if (change.field === 'password_changed') return 'Không hiển thị';
  if (change.old === null && change.new === null) return '—';
  if (change.old === null && change.new !== null) return change.new;
  return `${change.old ?? '—'} → ${change.new ?? '—'}`;
}

function fullTimeLabel(row: AuditRow): string {
  const occurredAt = fmtDateTime(row.occurredAt);
  if (row.deviceTime && fmtDateTime(row.deviceTime) !== occurredAt) {
    return `Thời điểm máy chủ: ${occurredAt}. Ghi trên máy: ${fmtDateTime(row.deviceTime)}`;
  }
  return occurredAt;
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: color.bg },
  content: { padding: 24, minHeight: '100%' },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600', marginBottom: 16 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12, marginBottom: 16 },
  filterField: { flexBasis: 140, flexGrow: 1, maxWidth: 200, gap: 6 },
  filterLabel: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  filterValue: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  selectInput: { width: '100%', height: 36, minHeight: 36, paddingVertical: 8, borderRadius: 8 },
  dateField: {
    width: '100%',
  },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0, 0, 0, 0.35)' },
  dialog: { width: '100%', maxWidth: 640, maxHeight: '85%', padding: 24, borderRadius: 8, backgroundColor: color.bg },
  change: { marginTop: 12, paddingTop: 8, borderTopWidth: 1, borderColor: color.border },
  close: { alignSelf: 'flex-end', marginTop: 12, padding: 8 },
  detailLink: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, textDecorationLine: 'underline' },
  cellText: { color: '#1A1A1A', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  pagination: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 36, paddingVertical: 8 },
  paginationText: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  paginationDisabled: { color: '#A3A3A3' },
  note: { marginTop: 16, color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { marginBottom: 12, color: '#991B1B', fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  loadingText: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  emptyMessage: { color: '#5C5C5C', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
