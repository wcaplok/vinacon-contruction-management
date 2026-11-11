import { sql } from 'kysely';
export const LIVE_QUERIES = [
    'TASK_TRACKING', 'TASK', 'MY_CREW_TASKS', 'TASK_START_BLOCKERS', 'TASK_COMPLETE_BLOCKERS',
    'TASK_DEPENDENTS', 'TASK_TIMELINE', 'DAILY_LOGS', 'ISSUES', 'ISSUE', 'INSPECTION_QUEUE',
    'INSPECTION_REQUEST', 'REVIEW_REQUESTS', 'EXCEPTIONS', 'OVERVIEW', 'CREW_LOAD', 'NOTIFICATIONS',
];
const subscribers = new Set();
export function hasChangeSubscribers() { return subscribers.size > 0; }
export function subscribeQueryChanges(projectIds, receive) {
    const subscriber = { projectIds, receive };
    subscribers.add(subscriber);
    return () => { subscribers.delete(subscriber); };
}
// Chỉ là tín hiệu xóa bộ nhớ đệm, không tạo sự kiện nghiệp vụ hay ghi thông báo.
export function publishQueryChanges(changes) {
    if (changes.queries.length === 0)
        return;
    for (const subscriber of subscribers) {
        const projectIds = changes.projectIds.filter(id => subscriber.projectIds.has(id));
        try {
            if (changes.projectIds.length > 0 && projectIds.length === 0) {
                if (changes.queries.includes('ME'))
                    subscriber.receive({ queries: ['ME'], projectIds: [] });
                continue;
            }
            subscriber.receive({ queries: changes.queries, projectIds });
        }
        catch { /* Một kết nối đã đóng không được làm giao dịch đã lưu thành công báo lỗi. */ }
    }
}
export async function collectQueryChanges(trx, afterId, afterNotificationId) {
    // ID có chỉ mục; xmin chỉ chọn các dòng thuộc chính giao dịch này, không lẫn giao dịch đồng thời.
    const logs = await trx.selectFrom('audit_log').select(['object_type', 'object_id', 'project_id', 'old_values', 'new_values'])
        .where('id', '>', afterId).where(sql `xmin = pg_current_xact_id()::text::xid`).execute();
    const projects = new Set();
    const tasks = new Set();
    const queries = new Set();
    for (const log of logs) {
        if (log.project_id !== null)
            projects.add(Number(log.project_id));
        if (log.object_type === 'task')
            tasks.add(log.object_id);
        for (const value of [log.old_values, log.new_values]) {
            if (!value || typeof value !== 'object' || Array.isArray(value))
                continue;
            if (value.project_id)
                projects.add(Number(value.project_id));
            if (value.task_id)
                tasks.add(String(value.task_id));
            if (value.predecessor_id)
                tasks.add(String(value.predecessor_id));
        }
        if (['account', 'project_member', 'area_assignment', 'project_crew', 'crew_member', 'project'].includes(log.object_type)) {
            queries.add('ME');
        }
        if (!['trade', 'work_type', 'catalog_version', 'checklist_item', 'inspection_point', 'inspection_criterion'].includes(log.object_type)) {
            for (const code of LIVE_QUERIES)
                queries.add(code);
        }
        queries.add('AUDIT_LOG');
        if (['project', 'project_section', 'area', 'project_threshold'].includes(log.object_type)) {
            for (const code of ['PROJECT', 'PROJECTS', 'PROJECT_STRUCTURE'])
                queries.add(code);
        }
        if (['work_type', 'catalog_version', 'checklist_item', 'inspection_point', 'inspection_criterion'].includes(log.object_type)) {
            for (const code of ['WORK_TYPES', 'CATALOG_VERSION', 'CATALOG_VERSIONS', 'CATALOG_SOURCES'])
                queries.add(code);
        }
    }
    const notifications = await trx.selectFrom('notification').select('project_id')
        .where('id', '>', afterNotificationId).where(sql `xmin = pg_current_xact_id()::text::xid`).execute();
    for (const notification of notifications) {
        queries.add('NOTIFICATIONS');
        if (notification.project_id !== null)
            projects.add(Number(notification.project_id));
    }
    if (tasks.size > 0) {
        const rows = await trx.selectFrom('task').select('project_id').where('id', 'in', [...tasks]).execute();
        for (const row of rows)
            projects.add(Number(row.project_id));
    }
    return { queries: [...queries], projectIds: [...projects].filter(Number.isSafeInteger) };
}
