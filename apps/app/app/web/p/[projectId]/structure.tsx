// MH-W07 Hạng mục và khu vực
import { useMemo, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { MESSAGES, SCREENS } from '@vinacon/shared';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { ApiClientError } from '../../../../src/api/client';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { Button } from '../../../../src/ui/Button';
import { ConfirmDialog } from '../../../../src/ui/ConfirmDialog';
import { DataTable, type DataColumn } from '../../../../src/ui/DataTable';
import { Field } from '../../../../src/ui/Field';
import { ProjectSetupTabs } from '../../../../src/ui/ProjectSetupTabs';
import { StatusChip } from '../../../../src/ui/StatusChip';
import { color, font } from '../../../../src/ui/theme';

const SCREEN = SCREENS.find((s) => s.code === 'MH-W07')!;

const ACTIVE_STATUS_LABEL = {
  ACTIVE: 'Đang dùng',
  INACTIVE: 'Ngừng dùng',
} as const;

const areaItemSchema = z.object({
  id: z.number(),
  code: z.string(),
  name: z.string(),
  locationDesc: z.string().nullable(),
  isActive: z.boolean(),
  canDelete: z.boolean(),
  taskCount: z.number(),
  coordinatorNames: z.array(z.string()),
});

const sectionItemSchema = z.object({
  id: z.number(),
  code: z.string(),
  name: z.string(),
  isActive: z.boolean(),
  canDelete: z.boolean(),
  taskCount: z.number(),
  areas: z.array(areaItemSchema),
});

const structureSchema = z.object({
  sections: z.array(sectionItemSchema),
});

type StructureData = z.infer<typeof structureSchema>;
type SectionItem = z.infer<typeof sectionItemSchema>;
type AreaItem = z.infer<typeof areaItemSchema>;
type StructureTableRow =
  | { kind: 'section'; section: SectionItem }
  | { kind: 'area'; section: SectionItem; area: AreaItem };

const createSectionSchema = z.object({
  code: z.string().trim().min(1, 'Bắt buộc nhập').max(20, 'Tối đa 20 ký tự'),
  name: z.string().trim().min(1, 'Bắt buộc nhập').max(200, 'Tối đa 200 ký tự'),
});

const editSectionSchema = z.object({
  name: z.string().trim().min(1, 'Bắt buộc nhập').max(200, 'Tối đa 200 ký tự'),
});

const createAreaSchema = z.object({
  code: z.string().trim().min(1, 'Bắt buộc nhập').max(20, 'Tối đa 20 ký tự'),
  name: z.string().trim().min(1, 'Bắt buộc nhập').max(200, 'Tối đa 200 ký tự'),
  locationDesc: z.string().max(255, 'Tối đa 255 ký tự').optional(),
});

const editAreaSchema = z.object({
  name: z.string().trim().min(1, 'Bắt buộc nhập').max(200, 'Tối đa 200 ký tự'),
  locationDesc: z.string().max(255, 'Tối đa 255 ký tự').optional(),
});

type CreateSectionValues = z.infer<typeof createSectionSchema>;
type EditSectionValues = z.infer<typeof editSectionSchema>;
type CreateAreaValues = z.infer<typeof createAreaSchema>;
type EditAreaValues = z.infer<typeof editAreaSchema>;

interface ConfirmState {
  action: 'SECTION_DEACTIVATE' | 'SECTION_ACTIVATE' | 'SECTION_DELETE' | 'AREA_DEACTIVATE' | 'AREA_ACTIVATE' | 'AREA_DELETE';
  id: number;
  code: string;
  name: string;
}

export default function StructureScreen() {
  const params = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(params.projectId);
  const { width } = useWindowDimensions();
  const isPhone = width < 768;
  const useCards = width < 900;

  const session = useSession();
  const currentProject = session.me?.projects.find((p) => p.id === projectId);
  const isClosed = currentProject?.status === 'CLOSED';
  const isManager = currentProject?.roles.includes('PROJECT_MANAGER');
  const canEdit = isManager && !isClosed;

  const [collapsedSections, setCollapsedSections] = useState<Set<number>>(() => new Set());

  // Modal states
  const [showCreateSection, setShowCreateSection] = useState(false);
  const [sectionCodeError, setSectionCodeError] = useState<string | null>(null);

  const [editingSection, setEditingSection] = useState<{ id: number; code: string; name: string } | null>(null);

  const [createAreaSection, setCreateAreaSection] = useState<{ id: number; code: string; name: string } | null>(null);
  const [areaCodeError, setAreaCodeError] = useState<string | null>(null);

  const [editingArea, setEditingArea] = useState<{
    id: number;
    sectionCode: string;
    sectionName: string;
    code: string;
    name: string;
    locationDesc: string | null;
  } | null>(null);

  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);

  // Queries & Commands
  const structureQuery = useQ('PROJECT_STRUCTURE', { projectId }, { enabled: Number.isInteger(projectId) && projectId > 0 });
  const createSection = useCmd('SECTION_CREATE', { invalidate: ['PROJECT_STRUCTURE'] });
  const updateSection = useCmd('SECTION_UPDATE', { invalidate: ['PROJECT_STRUCTURE'] });
  const setActiveSection = useCmd('SECTION_SET_ACTIVE', { invalidate: ['PROJECT_STRUCTURE'] });
  const deleteSection = useCmd('SECTION_DELETE', { invalidate: ['PROJECT_STRUCTURE'] });
  const createArea = useCmd('AREA_CREATE', { invalidate: ['PROJECT_STRUCTURE'] });
  const updateArea = useCmd('AREA_UPDATE', { invalidate: ['PROJECT_STRUCTURE'] });
  const setActiveArea = useCmd('AREA_SET_ACTIVE', { invalidate: ['PROJECT_STRUCTURE'] });
  const deleteArea = useCmd('AREA_DELETE', { invalidate: ['PROJECT_STRUCTURE'] });

  // Forms
  const createSectionForm = useForm<CreateSectionValues>({
    resolver: zodResolver(createSectionSchema),
    defaultValues: { code: '', name: '' },
  });

  const editSectionForm = useForm<EditSectionValues>({
    resolver: zodResolver(editSectionSchema),
    defaultValues: { name: '' },
  });

  const createAreaForm = useForm<CreateAreaValues>({
    resolver: zodResolver(createAreaSchema),
    defaultValues: { code: '', name: '', locationDesc: '' },
  });

  const editAreaForm = useForm<EditAreaValues>({
    resolver: zodResolver(editAreaSchema),
    defaultValues: { name: '', locationDesc: '' },
  });

  const parsed = useMemo(() => structureSchema.safeParse(structureQuery.data), [structureQuery.data]);
  const data: StructureData | null = parsed.success ? parsed.data : null;

  function toggleSection(sectionId: number) {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
  }

  // Section create / edit handlers
  function openCreateSection() {
    setMessage(null);
    setDialogError(null);
    setSectionCodeError(null);
    createSectionForm.reset({ code: '', name: '' });
    setShowCreateSection(true);
  }

  async function handleCreateSection(values: CreateSectionValues) {
    setMessage(null);
    setDialogError(null);
    setSectionCodeError(null);
    try {
      await createSection.mutateAsync({
        projectId,
        code: values.code.trim(),
        name: values.name.trim(),
      });
      setShowCreateSection(false);
      setMessage('Đã thêm hạng mục.');
    } catch (error) {
      if (error instanceof ApiClientError && (error.body.error.rule === 'uq_section_code' || error.status === 409)) {
        setSectionCodeError(`Mã ${values.code} đã có trong dự án. Nhập mã khác.`);
      } else {
        setDialogError(error instanceof Error ? error.message : 'Không thể thêm hạng mục.');
      }
    }
  }

  function openEditSection(section: SectionItem) {
    setMessage(null);
    setDialogError(null);
    editSectionForm.reset({ name: section.name });
    setEditingSection({ id: section.id, code: section.code, name: section.name });
  }

  async function handleEditSection(values: EditSectionValues) {
    if (!editingSection) return;
    setMessage(null);
    setDialogError(null);
    try {
      await updateSection.mutateAsync({
        sectionId: editingSection.id,
        name: values.name.trim(),
      });
      setEditingSection(null);
      setMessage('Đã cập nhật hạng mục.');
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : 'Không thể cập nhật hạng mục.');
    }
  }

  // Area create / edit handlers
  function openCreateArea(section: SectionItem) {
    setMessage(null);
    setDialogError(null);
    setAreaCodeError(null);
    createAreaForm.reset({ code: '', name: '', locationDesc: '' });
    setCreateAreaSection({ id: section.id, code: section.code, name: section.name });
  }

  async function handleCreateArea(values: CreateAreaValues) {
    if (!createAreaSection) return;
    setMessage(null);
    setDialogError(null);
    setAreaCodeError(null);
    try {
      await createArea.mutateAsync({
        sectionId: createAreaSection.id,
        code: values.code.trim(),
        name: values.name.trim(),
        locationDesc: values.locationDesc?.trim() ? values.locationDesc.trim() : '',
      });
      setCreateAreaSection(null);
      setMessage('Đã thêm khu vực.');
    } catch (error) {
      if (error instanceof ApiClientError && (error.body.error.rule === 'uq_area_code' || error.status === 409)) {
        setAreaCodeError(`Mã ${values.code} đã có trong hạng mục ${createAreaSection.code}. Nhập mã khác.`);
      } else {
        setDialogError(error instanceof Error ? error.message : 'Không thể thêm khu vực.');
      }
    }
  }

  function openEditArea(section: SectionItem, area: AreaItem) {
    setMessage(null);
    setDialogError(null);
    editAreaForm.reset({
      name: area.name,
      locationDesc: area.locationDesc ?? '',
    });
    setEditingArea({
      id: area.id,
      sectionCode: section.code,
      sectionName: section.name,
      code: area.code,
      name: area.name,
      locationDesc: area.locationDesc,
    });
  }

  async function handleEditArea(values: EditAreaValues) {
    if (!editingArea) return;
    setMessage(null);
    setDialogError(null);
    try {
      await updateArea.mutateAsync({
        areaId: editingArea.id,
        name: values.name.trim(),
        locationDesc: values.locationDesc?.trim() ? values.locationDesc.trim() : '',
      });
      setEditingArea(null);
      setMessage('Đã cập nhật khu vực.');
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : 'Không thể cập nhật khu vực.');
    }
  }

  // Confirmation actions
  function promptSetActiveSection(section: SectionItem, active: boolean) {
    setConfirmState({
      action: active ? 'SECTION_ACTIVATE' : 'SECTION_DEACTIVATE',
      id: section.id,
      code: section.code,
      name: section.name,
    });
  }

  function promptDeleteSection(section: SectionItem) {
    setConfirmState({
      action: 'SECTION_DELETE',
      id: section.id,
      code: section.code,
      name: section.name,
    });
  }

  function promptSetActiveArea(area: AreaItem, active: boolean) {
    setConfirmState({
      action: active ? 'AREA_ACTIVATE' : 'AREA_DEACTIVATE',
      id: area.id,
      code: area.code,
      name: area.name,
    });
  }

  function promptDeleteArea(area: AreaItem) {
    setConfirmState({
      action: 'AREA_DELETE',
      id: area.id,
      code: area.code,
      name: area.name,
    });
  }

  async function handleConfirm() {
    if (!confirmState) return;
    const { action, id } = confirmState;
    try {
      if (action === 'SECTION_DEACTIVATE') {
        await setActiveSection.mutateAsync({ sectionId: id, active: false });
        setMessage('Đã ngừng dùng hạng mục.');
      } else if (action === 'SECTION_ACTIVATE') {
        await setActiveSection.mutateAsync({ sectionId: id, active: true });
        setMessage('Đã dùng lại hạng mục.');
      } else if (action === 'SECTION_DELETE') {
        await deleteSection.mutateAsync({ sectionId: id });
        setMessage('Đã xóa hạng mục.');
      } else if (action === 'AREA_DEACTIVATE') {
        await setActiveArea.mutateAsync({ areaId: id, active: false });
        setMessage('Đã ngừng dùng khu vực.');
      } else if (action === 'AREA_ACTIVATE') {
        await setActiveArea.mutateAsync({ areaId: id, active: true });
        setMessage('Đã dùng lại khu vực.');
      } else if (action === 'AREA_DELETE') {
        await deleteArea.mutateAsync({ areaId: id });
        setMessage('Đã xóa khu vực.');
      }
      setConfirmState(null);
    } catch (error) {
      setConfirmState(null);
      setMessage(error instanceof Error ? error.message : 'Thao tác không thành công.');
    }
  }

  function getConfirmDetails(state: ConfirmState): { title: string; message: string } {
    switch (state.action) {
      case 'SECTION_DEACTIVATE':
        return {
          title: `Ngừng dùng hạng mục ${state.code} ${state.name}?`,
          message: 'Hạng mục ngừng dùng không chọn được khi lập Công việc mới; khu vực, Công việc và dữ liệu đã có giữ nguyên.',
        };
      case 'SECTION_ACTIVATE':
        return {
          title: `Dùng lại hạng mục ${state.code} ${state.name}?`,
          message: 'Hạng mục về Đang dùng và chọn được lại khi lập Công việc mới.',
        };
      case 'SECTION_DELETE':
        return {
          title: `Xóa hạng mục ${state.code} ${state.name}?`,
          message: 'Hạng mục chưa có khu vực nên xóa được. Thao tác được ghi vào lịch sử thay đổi.',
        };
      case 'AREA_DEACTIVATE':
        return {
          title: `Ngừng dùng khu vực ${state.code} ${state.name}?`,
          message: 'Khu vực ngừng dùng không chọn được khi lập Công việc mới; Công việc và dữ liệu đã có giữ nguyên.',
        };
      case 'AREA_ACTIVATE':
        return {
          title: `Dùng lại khu vực ${state.code} ${state.name}?`,
          message: 'Khu vực về Đang dùng và chọn được lại khi lập Công việc mới.',
        };
      case 'AREA_DELETE':
        return {
          title: `Xóa khu vực ${state.code} ${state.name}?`,
          message: 'Khu vực chưa có Công việc và chưa từng có người phụ trách nên xóa được. Thao tác được ghi vào lịch sử thay đổi.',
        };
    }
  }

  if (!Number.isInteger(projectId) || projectId < 1) {
    return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>Mã dự án không hợp lệ.</Text></View>;
  }

  if (structureQuery.isLoading) {
    return <View style={styles.page}><Text style={styles.muted}>Đang tải cấu trúc dự án…</Text></View>;
  }

  if (structureQuery.error || !data) {
    return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>{structureQuery.error instanceof Error ? structureQuery.error.message : 'Không tải được cấu trúc dự án.'}</Text></View>;
  }

  const sections = data.sections;
  const confirmation = confirmState ? getConfirmDetails(confirmState) : null;
    const tableRows: StructureTableRow[] = [];
    for (const section of sections) {
      tableRows.push({ kind: 'section', section });
      if (!collapsedSections.has(section.id)) {
        for (const area of section.areas) tableRows.push({ kind: 'area', section, area });
    }
    }

  const columns: DataColumn<StructureTableRow>[] = [
    {
      key: 'code',
      label: 'Mã',
      width: 150,
      render: (row) => row.kind === 'section' ? (
        <Pressable accessibilityRole="button" onPress={() => toggleSection(row.section.id)}>
          <Text numberOfLines={1} style={styles.sectionCodeText}>
            {collapsedSections.has(row.section.id) ? '▸' : '▾'} {row.section.code}
          </Text>
        </Pressable>
      ) : <Text numberOfLines={1} style={styles.areaCodeText}>└ {row.area.code}</Text>,
    },
    {
      key: 'name',
      label: 'Tên',
      width: 250,
      render: (row) => row.kind === 'section' ? (
        <Pressable accessibilityRole="button" onPress={() => toggleSection(row.section.id)}>
          <Text numberOfLines={1} style={styles.sectionNameText}>{row.section.name}</Text>
        </Pressable>
      ) : <Text numberOfLines={1} style={styles.cellText}>{row.area.name}</Text>,
    },
    {
      key: 'position',
      label: 'Vị trí',
      width: 230,
      render: (row) => (
        <Text numberOfLines={1} style={styles.cellText}>
          {row.kind === 'section' ? `${row.section.areas.length} khu vực` : row.area.locationDesc || '—'}
        </Text>
      ),
    },
    {
      key: 'taskCount',
      label: 'Số Công việc',
      width: 110,
      render: (row) => <Text numberOfLines={1} style={styles.cellText}>{row.kind === 'section' ? row.section.taskCount : row.area.taskCount}</Text>,
    },
    {
      key: 'status',
      label: 'Trạng thái',
      width: 140,
      render: (row) => {
        const isActive = row.kind === 'section' ? row.section.isActive : row.area.isActive;
        return <StatusChip label={ACTIVE_STATUS_LABEL[isActive ? 'ACTIVE' : 'INACTIVE']} colorName={isActive ? 'green' : 'gray'} />;
      },
    },
    {
      key: 'actions',
      label: 'Thao tác',
      width: 272,
      render: (row) => {
        if (!canEdit) return null;
        if (row.kind === 'section') {
          const section = row.section;
          return (
            <View style={styles.tableActions}>
              {section.isActive ? (
                <>
                  <Pressable accessibilityRole="button" onPress={() => openCreateArea(section)}><Text style={styles.tableActionText}>Thêm khu vực</Text></Pressable>
                  <Pressable accessibilityRole="button" onPress={() => openEditSection(section)}><Text style={styles.tableActionText}>Sửa</Text></Pressable>
                  {section.canDelete ? (
                    <Pressable accessibilityRole="button" onPress={() => promptDeleteSection(section)}><Text style={styles.tableActionText}>Xóa</Text></Pressable>
                  ) : (
                    <Pressable accessibilityRole="button" onPress={() => promptSetActiveSection(section, false)}><Text style={styles.tableActionText}>Ngừng dùng</Text></Pressable>
                  )}
                </>
              ) : (
                <>
                  <Pressable accessibilityRole="button" onPress={() => openEditSection(section)}><Text style={styles.tableActionText}>Sửa</Text></Pressable>
                  <Pressable accessibilityRole="button" onPress={() => promptSetActiveSection(section, true)}><Text style={styles.tableActionText}>Dùng lại</Text></Pressable>
                </>
              )}
            </View>
          );
        }

        const area = row.area;
        return (
          <View style={styles.tableActions}>
            <Pressable accessibilityRole="button" onPress={() => openEditArea(row.section, area)}><Text style={styles.tableActionText}>Sửa</Text></Pressable>
            {area.isActive ? (
              area.canDelete ? (
                <Pressable accessibilityRole="button" onPress={() => promptDeleteArea(area)}><Text style={styles.tableActionText}>Xóa</Text></Pressable>
              ) : (
                <Pressable accessibilityRole="button" onPress={() => promptSetActiveArea(area, false)}><Text style={styles.tableActionText}>Ngừng dùng</Text></Pressable>
              )
            ) : (
              <Pressable accessibilityRole="button" onPress={() => promptSetActiveArea(area, true)}><Text style={styles.tableActionText}>Dùng lại</Text></Pressable>
            )}
          </View>
        );
      },
    },
  ];

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={[styles.heading, isPhone && styles.headingPhone]}>
          <Text style={styles.title}>{SCREEN.name}</Text>
        {canEdit ? (
          <Button size="compact" label="Thêm hạng mục" onPress={openCreateSection} />
        ) : null}
      </View>

      {message ? <Text accessibilityLiveRegion="polite" style={styles.success}>{message}</Text> : null}

      {isClosed ? <Text style={styles.notice}>Dự án Đã kết thúc chỉ còn để xem và tra cứu.</Text> : null}

        <ProjectSetupTabs projectId={projectId} activeCode="MH-W07" />

      <Text style={styles.description}>
        Danh mục vị trí của dự án gồm hai cấp: hạng mục và các khu vực thuộc hạng mục. Công việc, kết quả kiểm và báo cáo gắn theo danh mục này.
      </Text>

      {useCards ? (
        <View style={styles.cardList}>
          {sections.length === 0 ? (
            <View style={styles.cardEmpty}>
              <Text style={styles.emptyText}>Chưa có hạng mục nào.</Text>
            </View>
          ) : null}

          {sections.map((section) => {
            const isExpanded = !collapsedSections.has(section.id);
            return (
              <View key={section.id} style={styles.sectionCard}>
                <View style={styles.sectionCardHeader}>
                  <View style={styles.sectionCardTitleRow}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => toggleSection(section.id)}
                      style={styles.sectionCardTitlePressable}
                    >
                      <Text style={styles.expandIcon}>{isExpanded ? '▾' : '▸'}</Text>
                      <Text style={styles.sectionCodeText}>{section.code}</Text>
                      <Text style={styles.sectionNameText} numberOfLines={2}>
                        {section.name}
                      </Text>
                    </Pressable>
                    <StatusChip
                      label={ACTIVE_STATUS_LABEL[section.isActive ? 'ACTIVE' : 'INACTIVE']}
                      colorName={section.isActive ? 'green' : 'gray'}
                    />
                  </View>

                  <View style={styles.sectionCardMetaRow}>
                    <Text style={styles.sectionCardMetaText}>
                      {section.areas.length} khu vực · {section.taskCount} Công việc
                    </Text>
                    {canEdit ? (
                      <View style={styles.sectionCardActions}>
                        {section.isActive ? (
                          <>
                            <Pressable accessibilityRole="button" onPress={() => openCreateArea(section)}>
                              <Text style={styles.actionLink}>Thêm khu vực</Text>
                            </Pressable>
                            <Text style={styles.actionDivider}>·</Text>
                            <Pressable accessibilityRole="button" onPress={() => openEditSection(section)}>
                              <Text style={styles.actionLink}>Sửa</Text>
                            </Pressable>
                            <Text style={styles.actionDivider}>·</Text>
                            {section.canDelete ? (
                              <Pressable accessibilityRole="button" onPress={() => promptDeleteSection(section)}>
                                <Text style={[styles.actionLink, styles.actionLinkDanger]}>Xóa</Text>
                              </Pressable>
                            ) : (
                              <Pressable accessibilityRole="button" onPress={() => promptSetActiveSection(section, false)}>
                                <Text style={styles.actionLink}>Ngừng dùng</Text>
                              </Pressable>
                            )}
                          </>
                        ) : (
                          <>
                            <Pressable accessibilityRole="button" onPress={() => openEditSection(section)}>
                              <Text style={styles.actionLink}>Sửa</Text>
                            </Pressable>
                            <Text style={styles.actionDivider}>·</Text>
                            <Pressable accessibilityRole="button" onPress={() => promptSetActiveSection(section, true)}>
                              <Text style={styles.actionLink}>Dùng lại</Text>
                            </Pressable>
                          </>
                        )}
                      </View>
                    ) : null}
                  </View>
                </View>

                {isExpanded ? (
                  <View style={styles.sectionCardBody}>
                    {section.areas.length === 0 ? (
                      <Text style={styles.emptyAreaText}>Hạng mục chưa có khu vực nào.</Text>
                    ) : (
                      section.areas.map((area) => (
                        <View key={area.id} style={styles.areaCardItem}>
                          <View style={styles.areaCardHeader}>
                            <View style={styles.areaCardIdentity}>
                              <Text style={styles.areaCodeBadge}>└ {area.code}</Text>
                              <Text style={styles.areaCardName}>{area.name}</Text>
                            </View>
                            <StatusChip
                              label={ACTIVE_STATUS_LABEL[area.isActive ? 'ACTIVE' : 'INACTIVE']}
                              colorName={area.isActive ? 'green' : 'gray'}
                            />
                          </View>

                          <View style={styles.areaCardDetails}>
                            <Text style={styles.areaDetailText}>
                              <Text style={styles.detailLabel}>Vị trí: </Text>
                              {area.locationDesc || '—'}
                            </Text>
                            <Text style={styles.areaDetailText}>
                              <Text style={styles.detailLabel}>Số Công việc: </Text>
                              {area.taskCount}
                            </Text>
                          </View>

                          {canEdit ? (
                            <View style={styles.areaCardActions}>
                              <Pressable accessibilityRole="button" onPress={() => openEditArea(section, area)}>
                                <Text style={styles.actionLink}>Sửa</Text>
                              </Pressable>
                              <Text style={styles.actionDivider}>·</Text>
                              {area.isActive ? (
                                area.canDelete ? (
                                  <Pressable accessibilityRole="button" onPress={() => promptDeleteArea(area)}>
                                    <Text style={[styles.actionLink, styles.actionLinkDanger]}>Xóa</Text>
                                  </Pressable>
                                ) : (
                                  <Pressable accessibilityRole="button" onPress={() => promptSetActiveArea(area, false)}>
                                    <Text style={styles.actionLink}>Ngừng dùng</Text>
                                  </Pressable>
                                )
                              ) : (
                                <Pressable accessibilityRole="button" onPress={() => promptSetActiveArea(area, true)}>
                                  <Text style={styles.actionLink}>Dùng lại</Text>
                                </Pressable>
                              )}
                            </View>
                          ) : null}
                        </View>
                      ))
                    )}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : (
          <DataTable
            columns={columns}
            rows={tableRows}
            tableWidth={1152}
            emptyLabel="Chưa có hạng mục nào."
            getRowKey={(row) => row.kind === 'section' ? `section-${row.section.id}` : `area-${row.area.id}`}
            getRowBackgroundColor={(row) => row.kind === 'section' ? '#F3F4F6' : undefined}
          />
      )}

      <Text style={styles.footerNote}>
        Nút Xóa chỉ hiện ở hạng mục chưa có khu vực và ở khu vực chưa có Công việc, chưa từng có người phụ trách; còn lại dùng Ngừng dùng. Mục ngừng dùng không chọn được khi lập Công việc mới; dữ liệu đã có giữ nguyên.
      </Text>

      {/* Modal Thêm hạng mục */}
      <Modal transparent visible={showCreateSection} animationType="fade" onRequestClose={() => setShowCreateSection(false)}>
        <View style={styles.overlay}>
          <View style={[styles.dialog, isPhone && styles.dialogPhone]}>
            <Text style={styles.dialogTitle}>Thêm hạng mục</Text>
            <ScrollView style={styles.formScroll} contentContainerStyle={styles.formFields} keyboardShouldPersistTaps="handled">
              <Controller
                control={createSectionForm.control}
                name="code"
                render={({ field, fieldState }) => (
                  <Field
                    label="Mã hạng mục"
                    required
                    placeholder="Ví dụ: NX, VP, HT"
                    value={field.value}
                    onChangeText={(value) => { field.onChange(value); setSectionCodeError(null); }}
                    onBlur={field.onBlur}
                    error={sectionCodeError ?? fieldState.error?.message}
                  />
                )}
              />
              <Controller
                control={createSectionForm.control}
                name="name"
                render={({ field, fieldState }) => (
                  <Field
                    label="Tên hạng mục"
                    required
                    placeholder="Ví dụ: Nhà xưởng, Nhà văn phòng"
                    value={field.value}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                  />
                )}
              />
              <Text style={styles.note}>Mã không được trùng trong dự án.</Text>
              {dialogError ? <Text accessibilityRole="alert" style={styles.error}>{dialogError}</Text> : null}
            </ScrollView>
            <View style={styles.dialogActions}>
              <Button size="compact" kind="secondary" label="Quay lại" onPress={() => setShowCreateSection(false)} />
              <Button
                size="compact"
                label={createSection.isPending ? 'Đang lưu…' : 'Lưu'}
                disabled={createSection.isPending}
                onPress={createSectionForm.handleSubmit(handleCreateSection)}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Sửa hạng mục */}
      <Modal transparent visible={Boolean(editingSection)} animationType="fade" onRequestClose={() => setEditingSection(null)}>
        <View style={styles.overlay}>
          <View style={[styles.dialog, isPhone && styles.dialogPhone]}>
            <Text style={styles.dialogTitle}>Sửa hạng mục {editingSection?.code}</Text>
            <ScrollView style={styles.formScroll} contentContainerStyle={styles.formFields} keyboardShouldPersistTaps="handled">
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Mã hạng mục</Text>
                <View style={styles.readonly}><Text style={styles.readonlyText}>{editingSection?.code}</Text></View>
              </View>
              <Controller
                control={editSectionForm.control}
                name="name"
                render={({ field, fieldState }) => (
                  <Field
                    label="Tên hạng mục"
                    required
                    value={field.value}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                  />
                )}
              />
              <Text style={styles.note}>Mã không đổi được. Mỗi lần sửa được ghi vào lịch sử thay đổi.</Text>
              {dialogError ? <Text accessibilityRole="alert" style={styles.error}>{dialogError}</Text> : null}
            </ScrollView>
            <View style={styles.dialogActions}>
              <Button size="compact" kind="secondary" label="Quay lại" onPress={() => setEditingSection(null)} />
              <Button
                size="compact"
                label={updateSection.isPending ? 'Đang lưu…' : 'Lưu'}
                disabled={updateSection.isPending}
                onPress={editSectionForm.handleSubmit(handleEditSection)}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Thêm khu vực */}
      <Modal transparent visible={Boolean(createAreaSection)} animationType="fade" onRequestClose={() => setCreateAreaSection(null)}>
        <View style={styles.overlay}>
          <View style={[styles.dialog, isPhone && styles.dialogPhone]}>
            <Text style={styles.dialogTitle}>Thêm khu vực</Text>
            <ScrollView style={styles.formScroll} contentContainerStyle={styles.formFields} keyboardShouldPersistTaps="handled">
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Hạng mục</Text>
                <View style={styles.readonly}>
                  <Text style={styles.readonlyText}>{createAreaSection ? `${createAreaSection.code} ${createAreaSection.name}` : ''}</Text>
                </View>
              </View>
              <Controller
                control={createAreaForm.control}
                name="code"
                render={({ field, fieldState }) => (
                  <Field
                    label="Mã khu vực"
                    required
                    placeholder="Ví dụ: K1, K2, T1"
                    value={field.value}
                    onChangeText={(value) => { field.onChange(value); setAreaCodeError(null); }}
                    onBlur={field.onBlur}
                    error={areaCodeError ?? fieldState.error?.message}
                  />
                )}
              />
              <Controller
                control={createAreaForm.control}
                name="name"
                render={({ field, fieldState }) => (
                  <Field
                    label="Tên khu vực"
                    required
                    placeholder="Ví dụ: Khu 1, Tầng 1"
                    value={field.value}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                  />
                )}
              />
              <Controller
                control={createAreaForm.control}
                name="locationDesc"
                render={({ field, fieldState }) => (
                  <Field
                    label="Vị trí (dải trục, tầng)"
                    placeholder="Ví dụ: Trục 1–5; 15 móng khung chính"
                    value={field.value ?? ''}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                  />
                )}
              />
              {dialogError ? <Text accessibilityRole="alert" style={styles.error}>{dialogError}</Text> : null}
            </ScrollView>
            <View style={styles.dialogActions}>
              <Button size="compact" kind="secondary" label="Quay lại" onPress={() => setCreateAreaSection(null)} />
              <Button
                size="compact"
                label={createArea.isPending ? 'Đang lưu…' : 'Lưu'}
                disabled={createArea.isPending}
                onPress={createAreaForm.handleSubmit(handleCreateArea)}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Sửa khu vực */}
      <Modal transparent visible={Boolean(editingArea)} animationType="fade" onRequestClose={() => setEditingArea(null)}>
        <View style={styles.overlay}>
          <View style={[styles.dialog, isPhone && styles.dialogPhone]}>
            <Text style={styles.dialogTitle}>Sửa khu vực {editingArea?.code}</Text>
            <ScrollView style={styles.formScroll} contentContainerStyle={styles.formFields} keyboardShouldPersistTaps="handled">
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Hạng mục</Text>
                <View style={styles.readonly}>
                  <Text style={styles.readonlyText}>{editingArea ? `${editingArea.sectionCode} ${editingArea.sectionName}` : ''}</Text>
                </View>
              </View>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Mã khu vực</Text>
                <View style={styles.readonly}><Text style={styles.readonlyText}>{editingArea?.code}</Text></View>
              </View>
              <Controller
                control={editAreaForm.control}
                name="name"
                render={({ field, fieldState }) => (
                  <Field
                    label="Tên khu vực"
                    required
                    value={field.value}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                  />
                )}
              />
              <Controller
                control={editAreaForm.control}
                name="locationDesc"
                render={({ field, fieldState }) => (
                  <Field
                    label="Vị trí (dải trục, tầng)"
                    value={field.value ?? ''}
                    selectTextOnFocus
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    error={fieldState.error?.message}
                  />
                )}
              />
              <Text style={styles.note}>Sửa được tên và vị trí; mỗi lần sửa được ghi vào lịch sử thay đổi.</Text>
              {dialogError ? <Text accessibilityRole="alert" style={styles.error}>{dialogError}</Text> : null}
            </ScrollView>
            <View style={styles.dialogActions}>
              <Button size="compact" kind="secondary" label="Quay lại" onPress={() => setEditingArea(null)} />
              <Button
                size="compact"
                label={updateArea.isPending ? 'Đang lưu…' : 'Lưu'}
                disabled={updateArea.isPending}
                onPress={editAreaForm.handleSubmit(handleEditArea)}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* ConfirmDialog for deactivation / activation / deletion */}
      {confirmation ? (
        <ConfirmDialog
          visible={Boolean(confirmState)}
          title={confirmation.title}
          message={confirmation.message}
          onCancel={() => setConfirmState(null)}
          onConfirm={handleConfirm}
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, width: '100%', gap: 16, paddingBottom: 48, backgroundColor: color.bg },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  headingPhone: { alignItems: 'flex-start', flexDirection: 'column' },
  titleGroup: { flex: 1, gap: 2 },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  subtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  success: { color: '#166534', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  notice: { padding: 12, borderWidth: 1, borderColor: '#FDE68A', borderRadius: 8, backgroundColor: '#FFFBEB', color: '#92400E', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  description: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  footerNote: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  tabs: { borderBottomWidth: 1, borderColor: color.border },
  tabList: { flexDirection: 'row', gap: 4 },
  tab: { paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: color.primary },
  tabText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  tabTextActive: { color: color.primary, fontWeight: '600' },
  tableFrame: { width: '100%', borderWidth: 1, borderColor: color.border, borderRadius: 8, overflow: 'hidden', backgroundColor: color.bg },
  tableScroll: { minWidth: '100%' },
  table: { width: '100%' },
  tableHeader: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 16, backgroundColor: '#F3F4F6', borderBottomWidth: 1, borderColor: color.border },
  headerCell: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  sectionRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 16, backgroundColor: '#F9FAFB', borderBottomWidth: 1, borderColor: color.border },
  sectionInfoPressable: { flexDirection: 'row', alignItems: 'center' },
  expandIcon: { fontSize: 14, color: '#1E40AF', fontWeight: '700' },
    sectionCodeText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
    sectionNameText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  areaRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 16, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderColor: '#F3F4F6' },
  areaCodeText: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  areaNameText: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  cell: { justifyContent: 'center', paddingVertical: 4 },
  cellText: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
    tableActions: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'nowrap' },
    tableActionText: { color: '#1D4ED8', fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  actionsCell: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 6,
  },
  cardList: { width: '100%', gap: 12 },
  cardEmpty: {
    padding: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: color.border,
  },
  sectionCard: {
    width: '100%',
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  sectionCardHeader: {
    padding: 14,
    backgroundColor: '#F9FAFB',
    gap: 10,
  },
  sectionCardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionCardTitlePressable: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionCardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  sectionCardMetaText: {
    color: color.textMuted,
    fontFamily: font.family,
    fontSize: 13,
    lineHeight: 18,
  },
  sectionCardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  sectionCardBody: {
    padding: 12,
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: color.border,
  },
  emptyAreaText: {
    color: color.textMuted,
    fontFamily: font.family,
    fontSize: 13,
    fontStyle: 'italic',
    padding: 8,
  },
  areaCardItem: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 6,
    padding: 12,
    backgroundColor: '#FAFAFA',
    gap: 8,
  },
  areaCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  areaCardIdentity: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  areaCodeBadge: {
    color: color.textMuted,
    fontFamily: font.family,
    fontSize: 13,
    fontWeight: '600',
  },
  areaCardName: {
    flex: 1,
    color: color.text,
    fontFamily: font.family,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
  areaCardDetails: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  areaDetailText: {
    color: color.text,
    fontFamily: font.family,
    fontSize: 13,
    lineHeight: 18,
  },
  detailLabel: {
    color: color.textMuted,
  },
  areaCardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  actionLink: { color: color.primary, fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '500' },
  actionLinkDanger: { color: '#DC2626' },
  actionDivider: { color: color.border, fontSize: 12 },
  emptyContainer: { padding: 32, alignItems: 'center', justifyContent: 'center' },
  emptyText: { color: color.textMuted, fontFamily: font.family, fontSize: 14 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 14 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: color.overlay },
  dialog: { width: '100%', maxWidth: 540, maxHeight: '90%', gap: 16, padding: 24, borderRadius: 12, backgroundColor: color.bg, shadowColor: '#000000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.18, shadowRadius: 24, elevation: 8 },
  dialogPhone: { maxHeight: '95%', padding: 18 },
  dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  formScroll: { flexGrow: 0 },
  formFields: { gap: 14, paddingBottom: 4 },
  fieldGroup: { gap: 6 },
  fieldLabel: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  readonly: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: '#F3F4F6' },
  readonlyText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  note: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 19 },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
});
