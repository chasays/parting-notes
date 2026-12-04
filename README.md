# Parting Notes

Collect private group farewell messages and open them together on the recipient's last day.

## Local development

Use Node.js 22 or later.

```sh
npm ci
npm run db:migrate:local
npm run dev
```

Run `npm test` with the site running. Set `CARDS_TEST_URL` if the Pages emulator uses a different port.

## Cloudflare Pages

The production site is [parting-notes.chiphub.top](https://parting-notes.chiphub.top/). The build publishes public metadata and a sitemap for this domain, and the Pages Worker redirects links from `parting-notes.pages.dev` to the same paths on the custom domain.

The Git integration builds `main` with `npm run build` and serves `dist`. The Pages Worker uses the `CARDS` D1 binding declared in `wrangler.toml`. Apply new D1 migrations deliberately before pushing a change that depends on them. A Git build only publishes the application.

Based on the Cloudflare Workers and D1 layout of [pvuv.ai](https://github.com/qiayue/pvuv.ai). See [LICENSE](LICENSE).
