// Живая проверка ассетов на боевом домене.
//
// Зачем: браузер всегда просит CSS и JS со сжатием (Accept-Encoding: gzip),
// а GitHub Pages кэширует сжатый и несжатый варианты файла отдельно. Однажды
// на poet-bunin.ru сжатый вариант /styles.css начал отдавать пустой 404
// (Content-Length: 0, ETag «…-0»), хотя обычный запрос без Accept-Encoding
// получал нормальные 53 684 байта. Читатель видел страницу без стилей,
// а ни одна проверка на это не смотрела.
//
// Скрипт запрашивает каждый ассет дважды — как браузер и как curl — и падает,
// если браузерный вариант не 200 или пустой.
//
// Лечение такой 404 — перезапуск выкладки (gh workflow run deploy.yml):
// новый деплой сбрасывает кэш Fastly вместе с отравленной записью.
//
// Запуск: node scripts/check-live.mjs [--json]

import { readConfig } from './seo-common.mjs';

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const config = readConfig();
const SITE = String(config.siteUrl || '').replace(/\/$/, '');
if (!SITE) {
  console.error('site.config.json: не задан siteUrl');
  process.exit(1);
}

// Минимумы взяты с запасом к реальным размерам: цель — заметить пустой ответ,
// а не ловить уменьшение файла на сотню байт.
const ASSETS = [
  { path: '/styles.css', min: 20000 },
  { path: '/app.js', min: 3000 },
  { path: '/theme.js', min: 100 },
];

// ?v= как на страницах: GitHub Pages игнорирует query в ключе кэша, но
// реальный адрес из HTML стоит проверять именно в таком виде.
const bust = `v=${Date.now().toString(36)}`;

async function grab(path, { gzip }) {
  const url = `${SITE}${path}?${bust}`;
  const headers = gzip ? { 'accept-encoding': 'gzip' } : {};
  const started = Date.now();
  const res = await fetch(url, { headers, redirect: 'follow' });
  const body = await res.text();
  return {
    status: res.status,
    bytes: Buffer.byteLength(body, 'utf8'),
    declared: Number(res.headers.get('content-length') || 0),
    encoding: res.headers.get('content-encoding') || '—',
    cache: res.headers.get('x-cache') || '—',
    etag: res.headers.get('etag') || '—',
    ms: Date.now() - started,
  };
}

const rows = [];
const errors = [];

for (const asset of ASSETS) {
  const [browser, plain] = await Promise.all([grab(asset.path, { gzip: true }), grab(asset.path, { gzip: false })]);
  const ok = browser.status === 200 && browser.bytes >= asset.min;
  if (!ok) {
    errors.push(
      `${asset.path}: браузерный вариант ${browser.status}, ${browser.bytes} Б (ждём 200 и ≥ ${asset.min}) — ` +
        `обычный запрос при этом ${plain.status}, ${plain.bytes} Б`,
    );
  }
  rows.push({ asset: asset.path, browser, plain, ok });
}

if (asJson) {
  console.log(JSON.stringify({ site: SITE, rows, errors }, null, 2));
} else {
  console.log(`Живая проверка ассетов: ${SITE}`);
  for (const row of rows) {
    const b = row.browser;
    const p = row.plain;
    console.log(
      `${row.ok ? '✓' : '✗'} ${row.asset.padEnd(12)} браузер ${b.status} ${String(b.bytes).padStart(6)} Б ` +
        `(${b.encoding}, ${b.cache}, ${b.ms} мс) · обычный запрос ${p.status} ${String(p.bytes).padStart(6)} Б`,
    );
  }
  for (const err of errors) console.log(`\n✗ ${err}`);
  if (errors.length) {
    console.log('\nЕсли сжатый вариант отдаёт 404 с Content-Length: 0 — это отравленная запись кэша GitHub Pages.');
    console.log('Перезапуск выкладки её убирает: gh workflow run deploy.yml --ref master');
  } else {
    console.log('\nАссеты отдаются и браузеру, и обычному запросу.');
  }
}

process.exit(errors.length ? 1 : 0);
