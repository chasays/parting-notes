import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const siteOrigin = 'https://parting-notes.chiphub.top';
const siteName = 'Parting Notes';
const siteId = siteOrigin + '/#website';
const previewUrl = siteOrigin + '/parting-notes-preview.png';
const previewAlt = 'Parting Notes group farewell card with an illustrated envelope';
const pages = [
  { path: '/', file: 'index.html', name: siteName, type: 'WebPage' },
  { path: '/demo', file: 'demo.html', name: 'Sample farewell card', type: 'WebPage' },
  { path: '/how-it-works', file: 'how-it-works.html', name: 'How to make a group farewell card', type: 'WebPage' },
  { path: '/farewell-message-examples', file: 'farewell-message-examples.html', name: 'Farewell message examples', type: 'CollectionPage' },
];

await mkdir('dist', { recursive: true });
await cp('public', 'dist', { recursive: true, filter: path => !path.endsWith('/.assetsignore') });

for (const page of pages) {
  const file = 'dist/' + page.file;
  const html = await readFile(file, 'utf8');
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
  const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
  const marker = '<!-- public metadata -->';
  if (!title || !description || !html.includes(marker)) throw new Error('Missing metadata in ' + page.file);
  const url = siteOrigin + page.path;
  const graph = [{
    '@type': page.type, '@id': url + '#webpage', url, name: title, description,
    isPartOf: { '@id': siteId }, inLanguage: 'en',
  }];
  if (page.path === '/') {
    graph.push({ '@type': 'WebSite', '@id': siteId, url, name: siteName, inLanguage: 'en' });
    graph.push({
      '@type': 'WebApplication', '@id': url + '#app', url, name: siteName, description,
      operatingSystem: 'Any', applicationCategory: 'LifestyleApplication', isAccessibleForFree: true,
    });
    graph[0].mainEntity = { '@id': url + '#app' };
  } else {
    const breadcrumbId = url + '#breadcrumb';
    graph[0].breadcrumb = { '@id': breadcrumbId };
    graph.push({
      '@type': 'BreadcrumbList', '@id': breadcrumbId, itemListElement: [
        { '@type': 'ListItem', position: 1, name: siteName, item: siteOrigin + '/' },
        { '@type': 'ListItem', position: 2, name: page.name, item: url },
      ],
    });
  }
  const jsonLd = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
  const metadata = [
    `<link rel="canonical" href="${url}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${siteName}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${description}">`,
    `<meta property="og:image" content="${previewUrl}">`,
    `<meta property="og:image:type" content="image/png">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${previewAlt}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<script type="application/ld+json">${jsonLd}</script>`,
  ];
  await writeFile(file, html.replace(marker, () => metadata.join('\n  ')));
}

await writeFile('dist/sitemap.xml', [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...pages.map(page => `  <url><loc>${siteOrigin}${page.path}</loc></url>`),
  '</urlset>', '',
].join('\n'));
await writeFile('dist/robots.txt', `User-agent: *\nDisallow: /api/\nSitemap: ${siteOrigin}/sitemap.xml\n`);

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/_worker.js',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  define: { SITE_ORIGIN: JSON.stringify(siteOrigin) },
});
await writeFile('dist/_routes.json', JSON.stringify({
  version: 1,
  include: ['/*'],
  exclude: ['/app.js', '/style.css'],
}));
