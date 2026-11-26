let appPromise;

function getApp() {
  if (!appPromise) {
    appPromise = import('tsx/esm/api')
      .then(({ register }) => {
        register();
        return import('../src/app.js');
      })
      .then(({ createApp }) => {
        return createApp();
      });
  }
  return appPromise;
}

export default {
  async fetch(request) {
    const rewrittenUrl = new URL(request.url);
    const originalPath = rewrittenUrl.searchParams.get('__path') || '/';
    rewrittenUrl.searchParams.delete('__path');
    const originalQuery = rewrittenUrl.searchParams.toString();
    rewrittenUrl.pathname = originalPath;
    rewrittenUrl.search = originalQuery;

    const init = {
      method: request.method,
      headers: request.headers,
      redirect: request.redirect,
      signal: request.signal,
    };
    if (request.body !== null && request.method !== 'GET' && request.method !== 'HEAD') {
      init.body = request.body;
      init.duplex = 'half';
    }

    return (await getApp()).fetch(new Request(rewrittenUrl, init));
  },
};
