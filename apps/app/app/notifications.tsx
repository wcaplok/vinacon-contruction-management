import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { COMMANDS, SCREENS, issueSchema, taskDetailSchema } from '@vinacon/shared';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiClientError, runQuery } from '../src/api/client';
import { useCmd, useQ } from '../src/api/hooks';
import { notificationFeedSchema } from '../src/notifications';
import { fmtNotificationDateGroup, fmtNotificationDateTime, fmtRelativeTime } from '../src/format';
import { useSession } from '../src/session';
import { NotificationFeedRow } from '../src/ui/NotificationFeedRow';
import { color, font } from '../src/ui/theme';

const SCREEN = SCREENS.find((screen) => screen.code === 'MH-C03')!;
const PAGE_SIZE = 20;

export default function NotificationsScreen() {
  const { me, selectedProjectId, selectProject } = useSession();
  const { notificationId: requestedNotificationId } = useLocalSearchParams<{ notificationId?: string }>();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const mobile = me?.channel === 'MOBILE';
  const [now, setNow] = useState(() => new Date());
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [notificationProjectId, setNotificationProjectId] = useState<number | null>(null);
  const [projectFilterVisible, setProjectFilterVisible] = useState(false);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [markingId, setMarkingId] = useState<number | null>(null);
  const [unavailableId, setUnavailableId] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const query = useQ('NOTIFICATIONS', {
    page,
    pageSize: PAGE_SIZE,
    unreadOnly,
    ...(notificationProjectId === null ? {} : { projectId: notificationProjectId }),
  }, { enabled: Boolean(me) });
  const parsed = notificationFeedSchema.safeParse(query.data);
  const feed = parsed.success ? parsed.data : null;
  const pageCount = Math.max(1, Math.ceil((feed?.total ?? 0) / PAGE_SIZE));
  const pageTokens = notificationPageTokens(page, pageCount);
  const markRead = useCmd('NOTIFICATION_MARK_READ', { invalidate: ['NOTIFICATIONS'] });
  const markAllRead = useCmd('NOTIFICATION_MARK_ALL_READ', { invalidate: ['NOTIFICATIONS'] });
  const current = feed?.items.find((item) => item.id === unavailableId) ?? null;
  const notificationGroups = useMemo(() => {
    const groups: Array<{ title: string; items: NonNullable<typeof feed>['items'] }> = [];
    for (const item of feed?.items ?? []) {
      const title = fmtNotificationDateGroup(item.createdAt, now);
      const currentGroup = groups[groups.length - 1];
      if (currentGroup?.title === title) currentGroup.items.push(item);
      else groups.push({ title, items: [item] });
    }
    return groups;
  }, [feed?.items, now]);

  useEffect(() => {
    if (feed?.page === page && page > pageCount) setPage(pageCount);
  }, [feed?.page, page, pageCount]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const openNotification = useCallback(async (notificationId: number) => {
    if (!feed || openingId !== null || markingId !== null || !me) return;
    const item = feed.items.find((candidate) => candidate.id === notificationId);
    if (!item) return;
    setOpeningId(item.id);
    setUnavailableId(null);
    setMessage(null);
    try {
      await markRead.mutateAsync({ notificationId: item.id });
        const project = item.projectId === null
          ? undefined
          : me.projects.find((candidate) => candidate.id === item.projectId);
        if (item.projectId !== null && !me.isAdmin && !project) {
          setUnavailableId(item.id);
          return;
        }
        const target = item.target;
        if (target === null) {
        setUnavailableId(item.id);
        return;
      }

        const targetScreen = SCREENS.find((screen) => screen.code === target.screen);
        const targetRoleAllowed = targetScreen?.roles.some((role) => role === 'ADMIN'
          ? me.isAdmin
          : item.projectId !== null
            ? project?.roles.includes(role) ?? false
            : me.projects.some((candidate) => candidate.roles.includes(role))) ?? false;
        if (!targetScreen || !targetScreen.channels.includes(me.channel) || !targetRoleAllowed) {
        setUnavailableId(item.id);
        return;
      }

        if (item.objectType === 'issue') {
          const issue = issueSchema.parse(await runQuery('ISSUE', { issueId: item.objectId }));
          if (issue.id !== item.objectId) {
            setUnavailableId(item.id);
            return;
          }
        } else if (item.objectType === 'task') {
          const taskId = target.params.taskId;
          if (typeof taskId !== 'number' || taskId !== item.objectId) {
            setUnavailableId(item.id);
            return;
          }
          const task = taskDetailSchema.parse(await runQuery('TASK', { taskId }));
          if (task.id !== item.objectId || task.projectId !== item.projectId) {
            setUnavailableId(item.id);
            return;
          }
      }

        const route = buildNotificationRoute(targetScreen.route, target.params);
        if (!route) {
          setUnavailableId(item.id);
          return;
        }
        if (item.projectId !== null) selectProject(item.projectId);
      router.replace(route as never);
    } catch (cause) {
      if (cause instanceof ApiClientError && ['FORBIDDEN', 'NOT_FOUND'].includes(cause.body.error.code)) {
        setUnavailableId(item.id);
      } else {
        setMessage(cause instanceof Error ? cause.message : 'Không thể mở thông báo. Thử lại sau.');
      }
    } finally {
      setOpeningId(null);
    }
  }, [feed, openingId, markingId, markRead.mutateAsync, me, selectProject]);

  async function markNotificationRead(notificationId: number): Promise<boolean> {
    if (markingId !== null || openingId !== null) return false;
    setMarkingId(notificationId);
    setMessage(null);
    setActionError(null);
    try {
      await markRead.mutateAsync({ notificationId });
      return true;
    } catch (cause) {
      setActionError(cause instanceof ApiClientError
        ? cause.message
        : 'Không thể đánh dấu thông báo đã đọc. Thử lại sau.');
      return false;
    } finally {
      setMarkingId(null);
    }
  }

  const autoOpenedNotificationId = useRef<number | null>(null);
  useEffect(() => {
    const notificationId = Number(requestedNotificationId);
    if (!requestedNotificationId || !Number.isSafeInteger(notificationId) || notificationId < 1 || !feed) return;
    if (!feed.items.some((item) => item.id === notificationId) || autoOpenedNotificationId.current === notificationId) return;
    autoOpenedNotificationId.current = notificationId;
    void openNotification(notificationId);
  }, [feed, openNotification, requestedNotificationId]);

  function close() {
    router.back();
  }

  async function markAllNotifications() {
    if (!feed?.unreadCount || markAllRead.isPending || markingId !== null) return;
    setMessage(null);
    try {
      await markAllRead.mutateAsync(notificationProjectId === null ? {} : { projectId: notificationProjectId });
      setMessage('Đã đánh dấu tất cả thông báo là đã đọc.');
    } catch {
      // Lỗi của lượt cập nhật được hiển thị từ trạng thái lệnh.
    }
  }

  if (!me) return null;

  const panelHeight = mobile ? undefined : Math.max(0, Math.min(height - 64, 290));
  const desktopPanelWidth = Math.min(Math.max(width - 24, 0), 440);
  const desktopPanelRight = Math.max(12, Math.min(120, width - desktopPanelWidth - 12));
  const projectSubtitle = me.projects.find((project) => project.id === selectedProjectId)?.name
    ?? me.projects[0]?.name
    ?? 'Thông báo';
  const currentProject = current === null || current.projectId === null
    ? undefined
    : me.projects.find((project) => project.id === current.projectId);
  const canReturnToCrewTasks = mobile && current?.objectType === 'task'
    && currentProject?.roles.includes('CREW_LEADER') === true;
  const taskCode = current?.objectType === 'task'
    ? current.content.match(/\b[A-Z0-9]{1,6}-\d{3}\b/)?.[0]
    : undefined;
  const taskRevocation = current?.objectType === 'task'
    ? /^Công việc (.+?) đã thu hồi khỏi (.+?)\. Lý do:/.exec(current.content)
    : null;
  const unavailableMessage = taskRevocation
    ? `${taskRevocation[1]} đã được thu hồi khỏi ${taskRevocation[2]} nên bạn không còn quyền xem Công việc này.`
    : 'Bạn không còn quyền xem mục này.';
  const unavailableTitle = taskCode ? `Không mở được ${taskCode}` : 'Không mở được thông báo';

    return (
      <>
        <Stack.Screen options={{
          presentation: mobile ? 'card' : 'transparentModal',
          animation: mobile ? 'slide_from_right' : 'fade',
          contentStyle: mobile ? styles.mobileScreen : styles.transparentScreen,
        }} />
        <View style={[styles.overlay, mobile
          ? {
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
            alignItems: 'stretch',
            justifyContent: 'flex-start',
            backgroundColor: color.bgMuted,
          }
          : styles.overlayWeb]}>
          <Pressable
            accessibilityLabel="Đóng danh sách thông báo"
            style={StyleSheet.absoluteFill}
            onPress={close}
          />
          <View
            accessibilityViewIsModal
            onStartShouldSetResponder={() => true}
            style={[styles.panel, mobile
              ? { width: '100%', maxHeight: '100%' }
              : {
                position: 'absolute',
                top: 52,
                right: desktopPanelRight,
                width: desktopPanelWidth,
                height: panelHeight,
                maxHeight: panelHeight,
              }, mobile && styles.panelMobile]}
          >
            <View style={[styles.headingRow, mobile && styles.headingRowMobile]}>
              {mobile ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Quay lại"
                  onPress={close}
                  style={styles.backButton}
                >
                  <Text style={styles.backText}>‹</Text>
                </Pressable>
              ) : null}
              <View style={styles.headingCopy}>
                <Text style={[styles.title, mobile && styles.titleMobile]}>{SCREEN.name}</Text>
                {mobile ? <Text numberOfLines={1} style={[styles.subtitle, styles.subtitleMobile]}>{projectSubtitle}</Text> : null}
              </View>
              {(unavailableId === null || mobile) && (Boolean(feed?.unreadCount) || markAllRead.isPending) ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ busy: markAllRead.isPending }}
                  disabled={markAllRead.isPending || openingId !== null || markingId !== null}
                  onPress={() => void markAllNotifications()}
                  style={[styles.markAll, mobile && styles.markAllMobile, markAllRead.isPending && styles.rowOpening]}
                >
                  <Text style={styles.markAllLabel}>
                    {markAllRead.isPending ? 'Đang đánh dấu…' : COMMANDS.NOTIFICATION_MARK_ALL_READ.title}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {unavailableId !== null && !mobile ? (
              <View style={styles.unavailable}>
                <Text style={styles.unavailableTitle}>Không còn quyền xem</Text>
                <Text style={styles.unavailableText}>{unavailableMessage}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setUnavailableId(null)}
                  style={styles.returnButton}
                >
                  <Text style={styles.returnButtonText}>Quay lại danh sách thông báo</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <View style={[styles.filtersRow, mobile && styles.filtersRowMobile]}>
                  <View style={[styles.filterTabs, mobile && styles.filterTabsMobile]}>
                    <Pressable
                      accessibilityRole="tab"
                      accessibilityState={{ selected: !unreadOnly }}
                      onPress={() => {
                        setUnreadOnly(false);
                        setPage(1);
                      }}
                      style={[styles.filterTab, !unreadOnly && styles.filterTabSelected]}
                    >
                      <Text style={[styles.filterTabText, !unreadOnly && styles.filterTabTextSelected]}>Tất cả</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="tab"
                      accessibilityState={{ selected: unreadOnly }}
                      onPress={() => {
                        setUnreadOnly(true);
                        setPage(1);
                      }}
                      style={[styles.filterTab, unreadOnly && styles.filterTabSelected]}
                    >
                      <Text style={[styles.filterTabText, unreadOnly && styles.filterTabTextSelected]}>
                        Chưa đọc ({feed?.unreadCount ?? 0})
                      </Text>
                    </Pressable>
                  </View>
                  {me.projects.length >= 2 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Lọc thông báo theo dự án"
                      accessibilityHint="Chọn một dự án hoặc xem thông báo của mọi dự án"
                      onPress={() => setProjectFilterVisible(true)}
                      style={[styles.projectFilter, mobile && styles.projectFilterMobile]}
                    >
                      <Text numberOfLines={1} style={styles.projectFilterText}>
                        {notificationProjectId === null
                          ? 'Mọi dự án'
                          : me.projects.find((project) => project.id === notificationProjectId)?.name ?? 'Mọi dự án'}
                      </Text>
                      <Text style={styles.projectFilterChevron}>⌄</Text>
                    </Pressable>
                  ) : null}
                </View>
                {query.error ? (
                  <Text accessibilityRole="alert" style={styles.error}>
                    {query.error instanceof Error ? query.error.message : 'Không tải được thông báo.'}
                  </Text>
                ) : null}
                {markAllRead.isError ? (
                  <Text accessibilityRole="alert" style={styles.error}>
                    {markAllRead.error instanceof ApiClientError
                      ? markAllRead.error.message : 'Không thể đánh dấu tất cả đã đọc. Thử lại sau.'}
                  </Text>
                ) : null}
                {actionError ? <Text accessibilityRole="alert" style={styles.error}>{actionError}</Text> : null}
                {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
                <ScrollView
                  style={styles.listScroll}
                  contentContainerStyle={[styles.listContent, mobile && styles.listContentMobile]}
                >
                  {query.isLoading ? <Text style={styles.state}>Đang tải thông báo…</Text> : null}
                  {!query.isLoading && !query.error && feed?.items.length === 0 ? (
                    <View style={[styles.empty, mobile && styles.emptyMobile]}>
                      <Text style={[styles.emptyTitle, mobile && styles.emptyTitleMobile]}>
                        {unreadOnly ? 'Không có thông báo chưa đọc.' : 'Chưa có thông báo nào.'}
                      </Text>
                      <Text style={[styles.emptyText, mobile && styles.emptyTextMobile]}>
                        {unreadOnly
                          ? 'Thông báo mới sẽ xuất hiện ở đây.'
                          : 'Thông báo về Công việc của Tổ, kết quả kiểm và vướng mắc của bạn sẽ hiện ở đây.'}
                      </Text>
                    </View>
                  ) : null}
                  {notificationGroups.map((group) => (
                    <View key={group.title}>
                      <Text style={styles.groupTitle}>{group.title}</Text>
                      {group.items.map((item, index) => {
                        const unread = item.readAt === null;
                        const itemDate = fmtRelativeTime(item.createdAt, now);
                        return (
                          <View key={item.id} style={mobile && index < group.items.length - 1 ? styles.rowMobileSeparated : undefined}>
                            <NotificationFeedRow
                              accessibilityLabel={`${item.projectName ?? 'Thông báo hệ thống'}, ${fmtNotificationDateTime(item.createdAt)}. ${item.content}${unread ? '. Chưa đọc' : ''}`}
                              mobile={mobile}
                              busy={openingId !== null || markingId !== null}
                              opening={openingId === item.id}
                              selected={unavailableId === item.id}
                              unread={unread}
                              tooltipText={fmtNotificationDateTime(item.createdAt)}
                              rowStyle={[
                                styles.row,
                                mobile && styles.rowMobile,
                                unread && (mobile ? styles.rowUnreadMobile : styles.rowUnread),
                              ]}
                              openingStyle={styles.rowOpening}
                              onOpen={() => void openNotification(item.id)}
                              onMarkRead={() => markNotificationRead(item.id)}
                            >
                              <View style={[styles.rowContent, mobile && styles.rowContentMobile]}>
                                {unread ? (
                                  <Text style={[styles.unreadLabel, mobile && styles.unreadLabelMobile]}>● Chưa đọc</Text>
                                ) : null}
                                <Text style={[styles.body, mobile && styles.bodyMobile, unread && styles.unreadText, mobile && unread && styles.unreadTextMobile]}>
                                  {item.content}
                                </Text>
                                <Text
                                  numberOfLines={mobile ? undefined : 1}
                                  style={[styles.projectName, mobile && styles.mobileFooter]}
                                >
                                  {`${item.projectName ?? 'Thông báo hệ thống'} · ${itemDate}`}
                                </Text>
                              </View>
                              {openingId === item.id ? <Text style={styles.opening}>…</Text> : null}
                            </NotificationFeedRow>
                          </View>
                        );
                      })}
                    </View>
                  ))}
                </ScrollView>
                {feed && feed.total > PAGE_SIZE ? (
                  <View style={styles.pagination}>
                    <Text style={styles.paginationText}>Trang {page} / {pageCount}</Text>
                    <View style={styles.pageButtons}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Trang trước"
                        disabled={page <= 1}
                        onPress={() => setPage((value) => Math.max(1, value - 1))}
                        style={[styles.pageButton, page <= 1 && styles.pageButtonDisabled]}
                      >
                        <Text style={styles.pageButtonText}>‹</Text>
                      </Pressable>
                      {pageTokens.map((token, index) => token === 'ellipsis' ? (
                        <Text key={`ellipsis-${index}`} style={styles.pageEllipsis}>…</Text>
                      ) : (
                        <Pressable
                          key={token}
                          accessibilityRole="button"
                          accessibilityLabel={`Trang ${token}`}
                          accessibilityState={{ selected: page === token }}
                          onPress={() => setPage(token)}
                          style={[styles.pageButton, styles.pageNumberButton, page === token && styles.pageButtonSelected]}
                        >
                          <Text style={[styles.pageButtonText, page === token && styles.pageButtonTextSelected]}>{token}</Text>
                        </Pressable>
                      ))}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Trang sau"
                        disabled={page >= pageCount}
                        onPress={() => setPage((value) => Math.min(pageCount, value + 1))}
                        style={[styles.pageButton, page >= pageCount && styles.pageButtonDisabled]}
                      >
                        <Text style={styles.pageButtonText}>›</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}
              </>
            )}
          </View>
        </View>
        <Modal
          visible={mobile && unavailableId !== null}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => setUnavailableId(null)}
        >
          <View style={styles.dialogBackdrop}>
            <View accessibilityViewIsModal style={styles.unavailableDialog}>
              <Text style={styles.dialogTitle}>{unavailableTitle}</Text>
              <Text style={styles.dialogBody}>{unavailableMessage}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const projectId = current?.projectId;
                  setUnavailableId(null);
                  if (canReturnToCrewTasks && projectId !== null && projectId !== undefined) {
                    selectProject(projectId);
                    router.replace(`/m/p/${projectId}/crew-tasks` as never);
                  }
                }}
                style={styles.dialogButton}
              >
                <Text style={styles.dialogButtonText}>
                  {canReturnToCrewTasks ? 'Về Công việc của Tổ' : 'Quay lại danh sách thông báo'}
                </Text>
              </Pressable>
            </View>
          </View>
        </Modal>
        <Modal
          visible={projectFilterVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setProjectFilterVisible(false)}
        >
          <View style={styles.dialogBackdrop}>
            <Pressable
              accessibilityLabel="Đóng bộ lọc dự án"
              style={StyleSheet.absoluteFill}
              onPress={() => setProjectFilterVisible(false)}
            />
            <View accessibilityViewIsModal style={styles.projectFilterDialog}>
              <Text style={styles.dialogTitle}>Lọc theo dự án</Text>
              <ScrollView style={styles.projectOptions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: notificationProjectId === null }}
                  onPress={() => {
                    setNotificationProjectId(null);
                    setPage(1);
                    setProjectFilterVisible(false);
                  }}
                  style={[styles.projectOption, notificationProjectId === null && styles.projectOptionSelected]}
                >
                  <Text style={[styles.projectOptionText, notificationProjectId === null && styles.projectOptionTextSelected]}>Mọi dự án</Text>
                </Pressable>
                {me.projects.map((project) => (
                  <Pressable
                    key={project.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: notificationProjectId === project.id }}
                    onPress={() => {
                      setNotificationProjectId(project.id);
                      setPage(1);
                      setProjectFilterVisible(false);
                    }}
                    style={[styles.projectOption, notificationProjectId === project.id && styles.projectOptionSelected]}
                  >
                    <Text numberOfLines={2} style={[styles.projectOptionText, notificationProjectId === project.id && styles.projectOptionTextSelected]}>
                      {project.name}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
              <Pressable
                accessibilityRole="button"
                onPress={() => setProjectFilterVisible(false)}
                style={styles.projectFilterClose}
              >
                <Text style={styles.projectFilterCloseText}>Đóng</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      </>
    );
}

function notificationPageTokens(currentPage: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);
  if (currentPage <= 4) return [1, 2, 3, 4, 5, 'ellipsis', totalPages];
  if (currentPage >= totalPages - 3) {
    return [1, 'ellipsis', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  }
  return [1, 'ellipsis', currentPage - 1, currentPage, currentPage + 1, 'ellipsis', totalPages];
}

function buildNotificationRoute(template: string, params: Record<string, string | number>): string | null {
  const usedParams = new Set<string>();
  let missingParam = false;
  const route = template.replace(/\[([^\]]+)\]/g, (_match, name: string) => {
    const value = params[name];
    if (value === undefined) {
      missingParam = true;
      return '';
    }
    usedParams.add(name);
    return encodeURIComponent(String(value));
  });
  if (missingParam) return null;
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (!usedParams.has(name)) query.set(name, String(value));
  }
  return query.size > 0 ? `${route}?${query.toString()}` : route;
}

const styles = StyleSheet.create({
  transparentScreen: { backgroundColor: 'transparent' },
  mobileScreen: { backgroundColor: color.bgMuted },
    overlay: { ...StyleSheet.absoluteFill, zIndex: 20, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: color.overlay },
    overlayWeb: { alignItems: 'flex-end', justifyContent: 'flex-start', padding: 0, backgroundColor: 'transparent' },
    panel: { overflow: 'hidden', padding: 8, borderRadius: 8, borderWidth: 1, borderColor: color.border, backgroundColor: color.bg, shadowColor: '#111827', shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
    panelMobile: { flex: 1, maxHeight: '100%', padding: 0, borderRadius: 0, borderWidth: 0, backgroundColor: color.bgMuted, shadowOpacity: 0, elevation: 0 },
    headingRow: { height: 40, minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 8, paddingHorizontal: 8, backgroundColor: color.bg },
    headingRowMobile: { height: 56, minHeight: 56, gap: 4, paddingHorizontal: 8, borderBottomWidth: 1, borderColor: color.border },
    filtersRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: color.border, backgroundColor: color.bg },
    filtersRowMobile: { paddingHorizontal: 8 },
    filterTabs: { flexDirection: 'row', gap: 4, paddingHorizontal: 8 },
    filterTabsMobile: { paddingHorizontal: 0 },
    filterTab: { minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderBottomWidth: 2, borderBottomColor: 'transparent' },
    filterTabSelected: { borderBottomColor: color.primary },
    filterTabText: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
    filterTabTextSelected: { color: color.primary, fontWeight: '600' },
    projectFilter: { minWidth: 0, maxWidth: 200, minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 8, paddingHorizontal: 10, borderWidth: 1, borderColor: color.border, borderRadius: 6, backgroundColor: color.bg },
    projectFilterMobile: { flex: 1, maxWidth: 180, marginHorizontal: 4 },
    projectFilterText: { flex: 1, minWidth: 0, color: color.text, fontFamily: font.family, fontSize: 12, lineHeight: 18 },
    projectFilterChevron: { color: color.textMuted, fontFamily: font.family, fontSize: 16, lineHeight: 18 },
    projectFilterDialog: { width: '100%', maxWidth: 360, maxHeight: '80%', gap: 6, padding: 18, borderRadius: 12, backgroundColor: color.bg },
    projectOptions: { flexGrow: 0, maxHeight: 360 },
    projectOption: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 6 },
    projectOptionSelected: { backgroundColor: color.primaryLight },
    projectOptionText: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20 },
    projectOptionTextSelected: { color: color.primary, fontWeight: '600' },
    projectFilterClose: { minHeight: 40, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
    projectFilterCloseText: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
    groupTitle: { paddingHorizontal: 12, paddingTop: 12, paddingBottom: 6, color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18, fontWeight: '600' },
    headingCopy: { flex: 1, minWidth: 0, gap: 0 },
    markAll: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 8 },
    markAllMobile: { minHeight: 44, maxWidth: '55%' },
    markAllLabel: { color: color.primary, fontFamily: font.family, fontSize: 13, lineHeight: 18, fontWeight: '600', textAlign: 'right' },
    title: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
    titleMobile: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
    subtitle: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 16, fontWeight: '500' },
    subtitleMobile: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
    backButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    backText: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
    listScroll: { flex: 1, minHeight: 0 },
    listContent: { gap: 0, padding: 0, paddingBottom: 0 },
    listContentMobile: { gap: 12, paddingHorizontal: 8, paddingTop: 12, paddingBottom: 20, alignItems: 'stretch' },
    row: { flexDirection: 'column', alignItems: 'stretch', gap: 2, paddingHorizontal: 8, paddingVertical: 10, borderRadius: 6, backgroundColor: 'transparent' },
    rowUnread: { backgroundColor: color.primaryLight },
    rowUnreadMobile: { backgroundColor: color.bg },
    rowMobile: { minHeight: 0, gap: 4, padding: 16, borderRadius: 12, backgroundColor: color.bg },
    rowMobileSeparated: { marginBottom: 12 },
  rowOpening: { opacity: 0.6 },
    rowContent: { flex: 1, minWidth: 0, gap: 2 },
    rowContentMobile: { gap: 4 },
    unreadLabel: { color: color.primary, fontFamily: font.family, fontSize: 12, lineHeight: 16, fontWeight: '500' },
    unreadLabelMobile: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
    projectName: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 16, fontWeight: '500' },
  unreadText: { fontWeight: '600' },
    unreadTextMobile: { fontWeight: '600' },
    body: { color: color.text, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '400' },
    bodyMobile: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
    mobileFooter: { fontSize: 14, lineHeight: 20 },
  opening: { color: color.primary, fontSize: 18, lineHeight: 20 },
  state: { padding: 20, color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 64, paddingHorizontal: 24 },
  emptyMobile: { width: '100%', alignSelf: 'stretch', alignItems: 'center', gap: 8, paddingVertical: 48, paddingHorizontal: 16, borderRadius: 12, backgroundColor: color.bg },
  emptyTitle: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  emptyTitleMobile: { fontWeight: '400', textAlign: 'center' },
  emptyText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  emptyTextMobile: { textAlign: 'center' },
  error: { marginHorizontal: 20, marginTop: 14, color: '#991B1B', fontFamily: font.family, fontSize: 14, lineHeight: 20 },
  message: { marginHorizontal: 20, marginTop: 12, color: color.primary, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  pagination: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, borderTopWidth: 1, borderColor: color.border },
  paginationText: { color: color.textMuted, fontFamily: font.family, fontSize: 13, lineHeight: 18 },
  pageButtons: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pageButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: color.border, borderRadius: 6, backgroundColor: color.bg },
  pageNumberButton: { width: 32 },
  pageButtonSelected: { borderColor: color.primary, backgroundColor: color.primaryLight },
  pageButtonDisabled: { opacity: 0.4 },
  pageButtonText: { color: color.text, fontFamily: font.family, fontSize: 22, lineHeight: 26 },
  pageButtonTextSelected: { color: color.primary, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  pageEllipsis: { width: 14, color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  unavailable: { alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 300, padding: 32 },
  unavailableIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: '#FEF3C7' },
  unavailableIconText: { color: '#92400E', fontSize: 22, fontWeight: '700' },
  unavailableTitle: { color: color.text, fontFamily: font.family, fontSize: 18, lineHeight: 26, fontWeight: '600' },
  unavailableText: { color: color.textMuted, fontFamily: font.family, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  unavailableContext: { color: color.textMuted, fontFamily: font.family, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  returnButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 18, marginTop: 8, borderRadius: 6, backgroundColor: color.primaryLight },
  returnButtonText: { color: color.primary, fontFamily: font.family, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  dialogBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: 'rgba(0,0,0,0.45)' },
  unavailableDialog: { width: '100%', maxWidth: 328, gap: 16, padding: 20, borderRadius: 12, backgroundColor: color.bg },
  dialogTitle: { color: color.text, fontFamily: font.family, fontSize: 20, lineHeight: 28, fontWeight: '600' },
  dialogBody: { color: color.text, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '400' },
  dialogButton: { height: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 8, backgroundColor: color.primary },
  dialogButtonText: { color: color.bg, fontFamily: font.family, fontSize: 16, lineHeight: 24, fontWeight: '600' },
});

