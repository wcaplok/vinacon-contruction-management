import { db } from '../db/kysely';
export const NOTIFICATIONS = async (ctx, params) => {
    const offset = (params.page - 1) * params.pageSize;
    const recipientId = String(ctx.accountId);
    const [rows, totalRow, unreadRow] = await Promise.all([
        db.selectFrom('notification as notification')
            .leftJoin('project as project', 'project.id', 'notification.project_id')
            .select([
            'notification.id as id',
            'notification.project_id as projectId',
            'project.name as projectName',
            'notification.content as content',
            'notification.object_type as objectType',
            'notification.object_id as objectId',
            'notification.created_at as createdAt',
            'notification.read_at as readAt',
        ])
            .where('notification.recipient_id', '=', recipientId)
            .orderBy('notification.created_at', 'desc')
            .orderBy('notification.id', 'desc')
            .limit(params.pageSize)
            .offset(offset)
            .execute(),
        db.selectFrom('notification')
            .select((eb) => eb.fn.countAll().as('total'))
            .where('recipient_id', '=', recipientId)
            .executeTakeFirstOrThrow(),
        db.selectFrom('notification')
            .select((eb) => eb.fn.countAll().as('total'))
            .where('recipient_id', '=', recipientId)
            .where('read_at', 'is', null)
            .executeTakeFirstOrThrow(),
    ]);
    const items = rows.map((row) => {
        const projectId = row.projectId === null ? null : Number(row.projectId);
        const objectId = Number(row.objectId);
        const target = projectId === null
            ? null
            : row.objectType === 'issue'
                ? {
                    screen: ctx.channel === 'WEB' ? 'MH-W19' : 'MH-M10',
                    params: { projectId, issueId: objectId },
                }
                : row.objectType === 'task'
                    ? {
                        screen: ctx.channel === 'WEB' ? 'MH-W16' : 'MH-M02',
                        params: ctx.channel === 'WEB' ? { projectId, taskId: objectId } : { taskId: objectId },
                    }
                    : null;
        return {
            id: Number(row.id),
            projectId,
            projectName: row.projectName,
            content: row.content,
            objectType: row.objectType,
            objectId,
            createdAt: formatDateTime(row.createdAt),
            readAt: row.readAt === null ? null : formatDateTime(row.readAt),
            target,
        };
    });
    return {
        items,
        total: Number(totalRow.total),
        unreadCount: Number(unreadRow.total),
        page: params.page,
        pageSize: params.pageSize,
    };
};
function formatDateTime(value) {
    return value instanceof Date ? value.toISOString() : value;
}
