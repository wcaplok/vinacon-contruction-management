import { z } from 'zod';

const pageSchema = z.object({ items: z.array(z.unknown()), total: z.number().int().nonnegative() }).passthrough();
const concurrentPages = 4;

export async function loadQueryPages(fetchPage: (page: number) => Promise<unknown>, pageSize: number, signal: AbortSignal) {
  const firstPage = pageSchema.parse(await fetchPage(1));
  const items = [...firstPage.items];
  const pageCount = Math.ceil(firstPage.total / pageSize);

  for (let start = 2; start <= pageCount; start += concurrentPages) {
    signal.throwIfAborted();
    const count = Math.min(concurrentPages, pageCount - start + 1);
    const pages = await Promise.all(Array.from({ length: count }, (_, offset) => fetchPage(start + offset)));
    for (const page of pages) items.push(...pageSchema.parse(page).items);
  }

  return { ...firstPage, items, total: items.length };
}
