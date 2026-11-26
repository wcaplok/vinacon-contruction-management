let handlerPromise;

function getHandler() {
  if (!handlerPromise) {
    handlerPromise = import('tsx/esm/api')
      .then(({ register }) => {
        register();
        return Promise.all([
          import('../src/app.js'),
          import('@hono/node-server'),
        ]);
      })
      .then(([{ createApp }, { getRequestListener }]) => {
        const app = createApp();
        return getRequestListener((request) => app.fetch(request));
      });
  }
  return handlerPromise;
}

export default async function apiHandler(request, response) {
  const rewrittenUrl = new URL(request.url || '/', 'https://vercel.invalid');
  const originalPath = rewrittenUrl.searchParams.get('__path') || '/';
  rewrittenUrl.searchParams.delete('__path');
  const originalQuery = rewrittenUrl.searchParams.toString();
  request.url = `${originalPath}${originalQuery ? `?${originalQuery}` : ''}`;
  return (await getHandler())(request, response);
}
