import { db } from '../db/kysely';
import { LIVE_QUERIES, subscribeQueryChanges } from '../services/query-changes';
export function queryStream(c, ctx) {
    const encoder = new TextEncoder();
    let cleanup = () => undefined;
    const body = new ReadableStream({
        start(controller) {
            let closed = false;
            let flushing;
            let checking = false;
            const pending = new Set();
            const projects = new Set();
            const close = () => {
                if (closed)
                    return;
                closed = true;
                cleanup();
                try {
                    controller.close();
                }
                catch { /* Luồng đã bị hủy từ phía thiết bị. */ }
            };
            const write = (frame) => {
                if (closed)
                    return;
                // Thiết bị không đọc kịp sẽ kết nối lại thay vì giữ hàng đợi vô hạn.
                if (controller.desiredSize !== null && controller.desiredSize <= 0) {
                    close();
                    return;
                }
                controller.enqueue(encoder.encode(frame));
            };
            const unsubscribe = subscribeQueryChanges(new Set(ctx.projects.keys()), changes => {
                changes.queries.forEach(code => pending.add(code));
                changes.projectIds.forEach(id => projects.add(id));
                if (flushing)
                    return;
                flushing = setTimeout(() => {
                    flushing = undefined;
                    write(`data: ${JSON.stringify({ queries: [...pending], projectIds: [...projects] })}\n\n`);
                    pending.clear();
                    projects.clear();
                }, 150);
            });
            const heartbeat = setInterval(() => {
                if (closed || checking)
                    return;
                checking = true;
                void db.selectFrom('auth_session as session').innerJoin('account', 'account.id', 'session.account_id')
                    .select(['session.ended_at', 'session.expires_at', 'account.status'])
                    .where('session.id', '=', ctx.sessionId).executeTakeFirst().then(session => {
                    if (!session || session.ended_at || session.status !== 'ACTIVE' || (session.expires_at && session.expires_at <= new Date()))
                        close();
                    else
                        write(': keepalive\n\n');
                }).catch(close).finally(() => { checking = false; });
            }, 30_000);
            cleanup = () => {
                unsubscribe();
                clearInterval(heartbeat);
                clearTimeout(flushing);
                c.req.raw.signal.removeEventListener('abort', close);
            };
            c.req.raw.signal.addEventListener('abort', close, { once: true });
            // Kết nối đầu tiên và kết nối lại đều làm mới một lần để bù khoảng mất kết nối.
            write(`data: ${JSON.stringify({ queries: [...LIVE_QUERIES, 'ME', 'AUDIT_LOG'], projectIds: [] })}\n\n`);
            if (c.req.raw.signal.aborted)
                close();
        },
        cancel() { cleanup(); },
    });
    return new Response(body, { headers: {
            'Content-Type': 'text/event-stream', 'Cache-Control': 'private, no-cache, no-transform',
            'X-Accel-Buffering': 'no',
        } });
}
