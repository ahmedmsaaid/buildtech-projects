/**
 * What search engines may read. The public pages are theirs; the dashboards
 * are behind a sign-in and say "noindex" themselves, and are listed here so
 * crawlers do not spend their visit on a sign-in page.
 */
import type { APIRoute } from 'astro';

const DASHBOARDS = ['admin', 'restaurant', 'gym', 'center', 'store'];

export const GET: APIRoute = ({ url }) => {
  const lines = [
    'User-agent: *',
    'Allow: /',
    // The path itself and what is under it, but not a customer whose address merely starts the same way.
    ...DASHBOARDS.flatMap((path) => [`Disallow: /${path}$`, `Disallow: /${path}/`]),
    'Disallow: /internal/',
    'Disallow: /enter',
    '',
    `Sitemap: ${new URL('/sitemap.xml', url).href}`,
    '',
  ];
  return new Response(lines.join('\n'), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
};
