/** Run via `npm run docs:api` (builds first). Writes docs/API.md from the live OpenAPI document so the reference can never drift from the code. */
import 'dotenv/config';
import { writeFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from '../dist/app.module.js';
import { configureApp } from '../dist/app.setup.js';

async function main() {
const app = await NestFactory.create(AppModule, { logger: ['error'], rawBody: true });
configureApp(app, { swagger: false });
await app.init();
const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('Broomz Helpers API').setVersion('1.0').addBearerAuth().build());

const groups = new Map();
for (const [path, item] of Object.entries(doc.paths)) {
  for (const [method, op] of Object.entries(item)) {
    if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
    const tag = op.tags?.[0] ?? 'Other';
    const auth = op.security?.length ? '🔒' : '🌐';
    const row = `| \`${method.toUpperCase()}\` | \`${path}\` | ${auth} | ${(op.summary ?? '').replace(/\|/g, '\\|')} |`;
    groups.set(tag, [...(groups.get(tag) ?? []), row]);
  }
}
let md = `# API reference\n\n_Generated from the OpenAPI document (\`npm run docs:api\`). Interactive version: \`/docs\`._\n\n` +
  `Base URL: \`/api/v1\`. 🌐 = public, 🔒 = needs \`Authorization: Bearer <accessToken>\` (role rules are in the README).\n\n` +
  `Conventions: amounts are integer **kobo**; errors are \`{ statusCode, error, message, details?, path, timestamp, requestId }\`; ` +
  `lists are \`{ data, meta: { page, limit, total, totalPages, hasNext, hasPrev } }\` with \`?page=&limit=&search=&sortBy=&sortOrder=\`.\n\n`;
for (const [tag, rows] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
  md += `## ${tag}\n\n| Method | Path | Auth | Description |\n|---|---|---|---|\n${rows.join('\n')}\n\n`;
}
writeFileSync('docs/API.md', md);
console.log(`Wrote docs/API.md (${[...groups.values()].reduce((a, r) => a + r.length, 0)} endpoints)`);
await app.close();
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
