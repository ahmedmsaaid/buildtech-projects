/**
 * The pages worth finding from a search: the home page, one page per product
 * to try it, and the two pages of terms. A customer's own address lists only
 * its front page.
 */
import type { APIRoute } from 'astro';
import { isDemoProduct } from '../lib/demo';
import { productList } from '../lib/products';

export const GET: APIRoute = ({ url, locals }) => {
  const paths = locals.hostAccount
    ? ['/']
    : ['/', ...productList.filter((product) => isDemoProduct(product.key)).map((product) => `/try/${product.key}`), '/terms', '/privacy'];

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((path) => `  <url><loc>${new URL(path, url).href}</loc></url>`).join('\n')}
</urlset>
`;
  return new Response(body, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
};
