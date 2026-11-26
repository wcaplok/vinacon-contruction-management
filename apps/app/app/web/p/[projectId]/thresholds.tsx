// MH-W10 Cấu hình ngưỡng
import { useEffect, useMemo, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { z } from 'zod';
import { ApiClientError } from '../../../../src/api/client';
import { useCmd, useQ } from '../../../../src/api/hooks';
import { useSession } from '../../../../src/session';
import { Button } from '../../../../src/ui/Button';
import { Field } from '../../../../src/ui/Field';
import { ProjectSetupTabs } from '../../../../src/ui/ProjectSetupTabs';
import { color, font } from '../../../../src/ui/theme';

const projectSchema = z.object({
  project: z.object({ status: z.enum(['PREPARING', 'ACTIVE', 'SUSPENDED', 'CLOSED']) }),
  thresholds: z.object({
    acceptanceWaitHours: z.number(),
    dueSoonDays: z.number(),
    issueResolveHours: z.number(),
    reviewWaitHours: z.number(),
    inspectionWaitHours: z.number(),
    consecutiveFailLimit: z.number(),
    staleProgressDays: z.number(),
  }),
});

const positiveInteger = z.string()
  .min(1, 'Bắt buộc nhập.')
  .regex(/^\d+$/, 'Nhập số nguyên lớn hơn 0.')
  .refine((value) => Number(value) > 0, 'Nhập số lớn hơn 0.')
  .refine((value) => Number(value) <= 32767, 'Giá trị vượt quá giới hạn lưu trữ.');

const formSchema = z.object({
  acceptanceWaitHours: positiveInteger,
  dueSoonDays: positiveInteger,
  issueResolveHours: positiveInteger,
  reviewWaitHours: positiveInteger,
  inspectionWaitHours: positiveInteger,
  consecutiveFailLimit: positiveInteger,
  staleProgressDays: positiveInteger,
});

type FormValues = z.input<typeof formSchema>;
type ThresholdField = keyof FormValues;

const fieldRows: ReadonlyArray<readonly [ThresholdField, string][]> = [
  [['acceptanceWaitHours', 'Chờ tiếp nhận quá (giờ)'], ['dueSoonDays', 'Sắp đến hạn trước (ngày)']],
  [['issueResolveHours', 'Vướng mắc chưa xử lý quá (giờ)'], ['reviewWaitHours', 'Yêu cầu xem xét chờ xét quá (giờ)']],
  [['inspectionWaitHours', 'Chờ QC kiểm quá (giờ)'], ['consecutiveFailLimit', 'Không đạt liên tiếp đến (lần)']],
  [['staleProgressDays', 'Số ngày không cập nhật tiến độ trước khi đánh dấu Lâu chưa cập nhật']],
];

export default function ThresholdsScreen() {
  const session = useSession();
  const params = useLocalSearchParams<{ projectId: string }>();
  const projectId = Number(params.projectId);
  const { width } = useWindowDimensions();
  const isPhone = width < 640;
  const projectQuery = useQ('PROJECT', { projectId }, { enabled: Number.isInteger(projectId) && projectId > 0 });
  const updateThresholds = useCmd('THRESHOLD_UPDATE', { invalidate: ['PROJECT'] });
  const [message, setMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    mode: 'onChange',
    defaultValues: {
      acceptanceWaitHours: '24',
      dueSoonDays: '2',
      issueResolveHours: '48',
      reviewWaitHours: '24',
      inspectionWaitHours: '24',
      consecutiveFailLimit: '3',
      staleProgressDays: '2',
    },
  });

  const parsed = useMemo(() => projectSchema.safeParse(projectQuery.data), [projectQuery.data]);
  const data = parsed.success ? parsed.data : null;
  const isClosed = data?.project.status === 'CLOSED';
  const isProjectManager = session.me?.projects.some((project) => project.id === projectId && project.roles.includes('PROJECT_MANAGER')) ?? false;
  const canEdit = isProjectManager && !isClosed;
  const { reset, trigger } = form;

  useEffect(() => {
    if (!data) return;
    reset({
      acceptanceWaitHours: String(data.thresholds.acceptanceWaitHours),
      dueSoonDays: String(data.thresholds.dueSoonDays),
      issueResolveHours: String(data.thresholds.issueResolveHours),
      reviewWaitHours: String(data.thresholds.reviewWaitHours),
      inspectionWaitHours: String(data.thresholds.inspectionWaitHours),
      consecutiveFailLimit: String(data.thresholds.consecutiveFailLimit),
      staleProgressDays: String(data.thresholds.staleProgressDays),
    });
    void trigger();
  }, [data?.thresholds, reset, trigger]);

  async function saveThresholds(values: FormValues) {
    setMessage(null);
    setSaveError(null);
    try {
      await updateThresholds.mutateAsync({
        projectId,
        acceptanceWaitHours: Number(values.acceptanceWaitHours),
        dueSoonDays: Number(values.dueSoonDays),
        issueResolveHours: Number(values.issueResolveHours),
        reviewWaitHours: Number(values.reviewWaitHours),
        inspectionWaitHours: Number(values.inspectionWaitHours),
        consecutiveFailLimit: Number(values.consecutiveFailLimit),
        staleProgressDays: Number(values.staleProgressDays),
      });
      setMessage('Đã lưu cấu hình ngưỡng.');
    } catch (error) {
      setSaveError(error instanceof ApiClientError ? error.message : 'Không thể lưu cấu hình ngưỡng.');
    }
  }

  if (!Number.isInteger(projectId) || projectId < 1) {
    return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>Mã dự án không hợp lệ.</Text></View>;
  }
  if (projectQuery.isLoading) {
    return <View style={styles.page}><Text style={styles.muted}>Đang tải cấu hình ngưỡng…</Text></View>;
  }
  if (!data) {
    const errorMessage = projectQuery.error instanceof ApiClientError ? projectQuery.error.message : 'Không tải được cấu hình ngưỡng.';
    return <View style={styles.page}><Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text></View>;
  }

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.title}>Cấu hình ngưỡng</Text>
      <ProjectSetupTabs projectId={projectId} activeCode="MH-W10" />

      {isClosed ? <Text style={styles.notice}>Dự án Đã kết thúc chỉ còn để xem và tra cứu.</Text> : null}
      {message ? <Text accessibilityLiveRegion="polite" style={styles.success}>{message}</Text> : null}
      {saveError ? <Text accessibilityRole="alert" style={styles.error}>{saveError}</Text> : null}

      <View style={styles.card}>
        {fieldRows.map((row, rowIndex) => (
          <View key={rowIndex} style={[styles.fieldsRow, isPhone && styles.fieldsColumn]}>
            {row.map(([name, label]) => (
              <View key={name} style={styles.field}>
                <Controller
                  control={form.control}
                  name={name}
                  render={({ field, fieldState }) => (
                    <Field
                      label={label}
                      required
                      value={field.value}
                      onChangeText={(value) => { field.onChange(value); setMessage(null); setSaveError(null); }}
                      onBlur={field.onBlur}
                      keyboardType="number-pad"
                      editable={canEdit}
                      error={fieldState.error?.message}
                      labelStyle={styles.fieldLabel}
                      errorStyle={styles.fieldError}
                      style={[styles.input, fieldState.error && styles.inputError, !canEdit && styles.inputReadonly]}
                    />
                  )}
                />
              </View>
            ))}
          </View>
        ))}

        <Text style={styles.helper}>Mỗi giá trị phải lớn hơn 0. Vượt ngưỡng thì Công việc có nhãn cảnh báo Cần chú ý hoặc Sắp đến hạn.</Text>
        <View style={styles.footer}>
          {canEdit ? (
            <Button
              size="compact"
              label={updateThresholds.isPending ? 'Đang lưu…' : 'Lưu'}
              disabled={!form.formState.isValid || updateThresholds.isPending}
              onPress={form.handleSubmit(saveThresholds)}
            />
          ) : null}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, width: '100%', gap: 16, paddingBottom: 48, backgroundColor: color.bg },
  title: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  card: { width: '100%', maxWidth: 760, alignSelf: 'flex-start', gap: 16, padding: 16, borderWidth: 1, borderColor: color.border, borderRadius: 8, backgroundColor: color.bg },
  fieldsRow: { flexDirection: 'row', gap: 16, width: '100%' },
  fieldsColumn: { flexDirection: 'column' },
  field: { flex: 1, minWidth: 0 },
  fieldLabel: { fontFamily: font.family, lineHeight: 20 },
  fieldError: { fontFamily: font.family, fontSize: 12, lineHeight: 16 },
  input: { height: 36, minHeight: 36, paddingVertical: 8, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  inputError: { borderColor: '#991B1B' },
  inputReadonly: { backgroundColor: color.bgMuted },
  helper: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
  footer: { width: '100%', alignItems: 'flex-end' },
  success: { color: '#166534', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  notice: { padding: 12, borderWidth: 1, borderColor: '#FDE68A', borderRadius: 8, backgroundColor: '#FFFBEB', color: '#92400E', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  muted: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  error: { color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
});
