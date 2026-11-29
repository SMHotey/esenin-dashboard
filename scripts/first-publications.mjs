// Первые публикации: разбор библиографической записи «где впервые напечатано».
//
// Исходные данные — поле published в data/works.json. Записи пришли из
// библиографических описаний (Полное собрание сочинений, Викитека) и написаны
// по-разному: «журн. «Голос жизни», 1915, № 17, 22 апреля, с. 13»,
// «Красная новь, 1925, № 9, ноябрь, с. 143», «Сборники т-ва «Знание». 1910. Кн. 30»,
// «1891Впервые — в газете «Новое время»…». Модуль приводит их к одной структуре:
// тип издания, название, год, выпуск/дата, страницы.
//
// Правило честности: если издание в записи не названо (стоит только год или дата)
// или запись говорит об автографе / собрании сочинений, а не о публикации,
// запись не приписывается ни одному изданию.

const MONTH = '(янв[а-яё]*|февр[а-яё]*|март[а-яё]*|апр[а-яё]*|ма[йя][а-яё]*|июн[а-яё]*|июл[а-яё]*|авг[а-яё]*|сент[а-яё]*|окт[а-яё]*|нояб[а-яё]*|дек[а-яё]*)';

export function cleanBiblio(raw) {
  let t = String(raw || '');
  t = t.replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, ' ').replace(/<ref[^>]*\/>/gi, ' ');
  t = t.replace(/<[^>]+>/g, ' ');
  t = t.replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1').replace(/\[\[([^\]]*)\]\]/g, '$1');
  // Квадратные скобки — вики-ссылки, но [1918] — это год издания, его сохраняем.
  t = t.replace(/\[https?:\/\/\S+\s+([^\]]+)\]/g, '$1').replace(/\[(?!\d{4}\])[^\]]*\]/g, ' ');
  t = t.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&laquo;/gi, '«').replace(/&raquo;/gi, '»');
  t = t.replace(/&#\d+;/g, ' ').replace(/&[a-z]+;/gi, ' ');
  // Кавычки: „…“ (немецкий набор) → «…», одиночные “ ” — закрывающие.
  t = t.replace(/„/g, '«').replace(/[“”]/g, '»');
  // Вложенные кавычки склеиваем в одни: «Литературное приложение журнала «Москва»».
  let prev;
  do { prev = t; t = t.replace(/«([^«»]*)«([^»]*)»/g, '«$1$2»'); } while (t !== prev);
  t = t.replace(/\[\[|\]\]/g, ' ');
  t = t.replace(/^w:/, '');
  return t.replace(/\s+/g, ' ').trim();
}

// Записи, которые вообще не являются первой публикацией.
const NOT_A_PUBLICATION = /^(Полное собрание сочинений|Полн\.?\s*собр|ПСС|Собрание сочинений|Собр\.?\s*соч|Сочинения\b|Печатается по|Публикуется по|Чернов\w* автограф|Белов\w* автограф|Автограф|Автобиограф|Записная книжка|Из архива)/i;

// Отделы, рубрики и пояснения внутри описания — не издания.
const NOISE = /\((?:в статье|в заметке|под заголовком|под загл\.|с подзаг|без подписи|ценз\.|в составе|с незначительными|не полностью|отрывок)[^)]*\)/gi;
const NOISE_TAIL = /,?\s*(?:под заголовком|под загл\.|с подзаголовком|с подзаг\.|без подписи|в составе цикла|помета:)[\s\S]*$/i;

// Тип издания определяется по помете ВНЕ кавычек: иначе «Петербургская газета»
// в кавычках давала «газету» и название из одного обрывка.
// Победитель — помета, стоящая ближе к началу записи: в
// «М.: Изд. ред. журналов «Детское чтение»» книга важнее упоминания журналов.
function splitType(masked) {
  const table = [
    ['журнал', /(?:журнал[а-яё]*|журн)\.?(?=\s|,|;|$)/iu],
    ['газета', /(?:газет[а-яё]*|газ)\.?(?=\s|,|;|$)/iu],
    ['сборник', /(?:сборник[а-яё]*|сб)\.?(?=\s|,|;|$)/iu],
    ['сборник', /(?:альманах[а-яё]*|альм|антологи[а-яё]*|ежегодник[а-яё]*)\.?(?=\s|,|;|$)/iu],
    ['книга', /(?:изд-во|издательств[а-яё]*|книгоизд[а-яё]*|изд)\.?(?=\s|,|;|$)/iu],
  ];
  let best = null;
  for (const [type, re] of table) {
    const m = masked.match(re);
    if (m && (!best || m.index < best.index)) best = { type, index: m.index, length: m[0].length, text: m[0] };
  }
  return best || { type: null, index: -1, length: 0, text: '' };
}

// Название издания: сначала ведущее имя собственное до точки/запятой/года,
// только потом кавычки. Иначе «Детское чтение. 1897, под загл. «Ночь»» давало
// изданием «Ночь» — альтернативное заглавие стихотворения.
// Точка внутри сокращения («Ежемесячные лит. приложения к ж. «Нива»») название
// не обрывает: границей считается только точка перед новым словом с заглавной.
function pickName(text) {
  const stop = text.search(/(?:\.(?=\s*[А-ЯЁA-Z«])|[,;:])|\s(?:1[789]\d{2}|20\d{2})\b/);
  const lead = (stop > 0 ? text.slice(0, stop) : text).trim();
  const danglingPreposition = /(?:^|\s)(?:к|в|во|на|с|со|от|до|для|по|и|при)$/i.test(lead);
  if (lead && /^[А-ЯЁ]/.test(lead) && lead.split(/\s+/).length <= 8 && !danglingPreposition) return lead;
  const quoted = text.match(/«([^»]{2,70})»/);
  if (quoted) return quoted[1];
  return lead && /^[А-ЯЁ]/.test(lead) && lead.split(/\s+/).length <= 8 ? lead : null;
}

// Год публикации: последний в первом сегменте записи.
// «Памятка… 4/X.1895 — 28/XII 1925. М., 1926» → 1926, а не 1895.
function pickYear(text) {
  const years = [...String(text).matchAll(/(?<![./\d])(1[78]\d{2}|19\d{2}|20\d{2})(?![\d])/g)].map((m) => Number(m[1]));
  return years.length ? years[years.length - 1] : null;
}

function pickDetail(text) {
  const out = [];
  const issue = text.match(/№\s*(\d+(?:\s*[\/—–-]\s*\d+)?)/);
  if (issue) out.push(`№ ${issue[1].replace(/\s+/g, '')}`);
  const day = text.match(new RegExp(`\\b(\\d{1,2})\\s+${MONTH}`, 'i'));
  const month = text.match(new RegExp(MONTH, 'i'));
  if (day) out.push(`${Number(day[1])} ${day[2].toLowerCase()}`);
  else if (month) out.push(month[1].toLowerCase());
  const pages = text.match(/(?:с|стр|стб)\.\s*‹?(\d+(?:\s*[—–-]\s*\d+)?)›?/i);
  if (pages) out.push(`с. ${pages[1].replace(/\s+/g, '')}`);
  return out.join(', ');
}

function slugify(s) {
  const map = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
  return String(s).toLowerCase().split('').map((c) => (map[c] !== undefined ? map[c] : c)).join('')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'izdanie';
}

function tidyName(name) {
  let n = String(name).replace(/\s+/g, ' ').trim();
  n = n.replace(/^[А-ЯЁ][а-яё]+\s+(?=«)/, ''); // «Юмористический «Осколки»» → ««Осколки»»
  n = n.replace(/^[«»"'.,;:\s]+/, '').replace(/[«»"'.,;:\s]+$/, '');
  if ((n.match(/«/g) || []).length !== (n.match(/»/g) || []).length) n = n.replace(/[«»]/g, '');
  n = n.replace(/(^|[\s(])Кр\.\s*/g, '$1Красная '); // «Кр. новь» → «Красная новь»
  n = n.replace(/\.\s*(?:Веч|Утр|Вечерн\w*|Дневн\w*)\b[\s\S]*$/i, ''); // «…газета. Веч. вып.»
  n = n.replace(/\.\s*\d{1,2}\/[IVX]+\b[\s\S]*$/i, ''); // «Памятка… 4/X.1895 — 28/XII 1925»
  n = n.replace(/\s*\((?:сб\.|сборник|журн\.?|газ\.?)[^)]*\)$/i, '');
  return n.trim();
}

export const TYPE_LABEL = {
  журнал: 'журнал', газета: 'газета', периодика: 'периодика',
  сборник: 'сборник', книга: 'книга',
};

export const SECTION_TITLES = {
  журнал: 'Журналы и газеты',
  газета: 'Журналы и газеты',
  периодика: 'Журналы и газеты',
  сборник: 'Сборники, альманахи, антологии',
  книга: 'Книги и отдельные издания',
};

// Разбор одной записи → { type, name, year, detail } или null.
// authorNames — имя автора в вариантах записи («Сергей Есенин», «Есенин С. А.»):
// по нему срезается издательский штамп «Сергей Есенин. Радуница, Пг., …».
export function parseFirstPublication(raw, { authorNames = [] } = {}) {
  const s = cleanBiblio(raw);
  if (!s || NOT_A_PUBLICATION.test(s)) return null;

  // Первая публикация — до «;»: дальше идут перепечатки.
  let head = s.split(';')[0].trim();
  head = head.replace(NOISE, ' ').replace(NOISE_TAIL, '').trim();
  // Рубрика капслоком перед двоеточием — заголовок цикла, а не издание.
  head = head.replace(/^(?=[^:]*\s)[А-ЯЁ][А-ЯЁ\s,.]{2,40}:\s*/, '');
  for (const a of authorNames) {
    const re = new RegExp(`^${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s*[.,])?\\s+`, 'i');
    head = head.replace(re, '');
  }
  head = head.replace(/^\d{4}\s*(?=Впервые)/i, '');
  head = head.replace(/^Впервые\s*(?:—|-|:)?\s*/i, '');
  head = head.replace(/^(?:в|во|на)\s+(?=(?:газет|журнал|сборник|альманах))/i, '');
  if (!/[А-ЯЁа-яё]/.test(head)) return null;
  if (NOT_A_PUBLICATION.test(head)) return null; // «Собр. соч.» после снятия штампа автора

  const year = pickYear(head);
  const detail = pickDetail(head);

  // Отдельная книга: «Бунин И. А. Стихи и рассказы. М.: Изд. ред. журнала…».
  if (/^[А-ЯЁ][а-яё]+\s+[А-ЯЁ]\.\s?[А-ЯЁ]\./.test(head)) {
    const title = head.match(/^[А-ЯЁ][а-яё]+\s+[А-ЯЁ]\.\s?[А-ЯЁ]\.\s*([^.,;]+)/);
    return { type: 'книга', name: tidyName(title ? title[1] : 'Отдельные издания'), year, detail: '' };
  }

  const masked = head.replace(/«[^»]*»/g, (m) => '"' + 'Q'.repeat(Math.max(0, m.length - 2)) + '"');
  const { type, index, length, text: markText } = splitType(masked);
  // Помету снимаем, только если это сокращение («Газ.», «журн.», «Сб.»), если она
  // после строчных слов («юмористический журнал») или стоит прямо перед кавычками.
  // «Журнал для всех», «Наш журнал», «Красная газета» — названия, слово в них не режем.
  const before = head.slice(0, index).trim();
  const after = head.slice(index + length);
  const dropMark = Boolean(type) && (
    markText.replace(/\.$/, '').length <= 5 ||
    /^[а-яёё\-\s]+$/.test(before) ||
    /^\s*[«"',.]*\s*«/.test(after) ||
    (index === 0 && /^\s*$/.test(before) && !/^\s+[а-яё]/.test(after))
  );
  const rest = (dropMark ? before + ' ' + after : head).trim();
  const rawName = pickName(rest) || '';
  const name = tidyName(rawName);
  if (!name || !/^[А-ЯЁA-Z0-9]/.test(name)) return null;
  if (/^[IVX]+[.\s]/.test(name)) return null; // «XV. Врачи, окончившие курс…» — строка библиографии

  let resolved = type;
  if (!resolved) {
    // Пометы нет — тип по признакам записи: номер выпуска выдаёт периодику,
    // «Кн. N» — сборник, город с годом — книгу, издательство в кавычках — книгу.
    if (/№\s*\d/.test(head)) resolved = 'периодика';
    else if (/Кн\.\s*\d/.test(head)) resolved = 'сборник';
    else if (/(?:^|[\s,.])(?:М|СПб|Пг|Л|П|Киев|Одесса|Харьков|Берлин|Париж)\.?\s*(?:[:,]\s*(?:[А-ЯЁа-яё«]|1[89]\d{2}|20\d{2})|(?:1[89]\d{2}|20\d{2}))/i.test(head)) resolved = 'книга';
    else if (/\bтт?\.\s*\d|Госиздат|ГИХЛ|Academia|Гослитиздат/.test(head)) resolved = 'книга';
    else if (/«[^»]+»/.test(head) && head.indexOf('«') > 0) resolved = 'книга'; // издательство в кавычках после названия
    else resolved = 'периодика';
  }

  return { type: resolved, name, year, detail };
}

// Сводка по корпусу: издания → произведения.
export function buildFirstPublications(works, opts = {}) {
  const raw = [];
  const unknown = [];
  for (const w of works) {
    const parsed = parseFirstPublication(w.published, opts);
    if (!parsed) {
      if (String(w.published || '').trim()) unknown.push(w);
      continue;
    }
    raw.push({ w, parsed });
  }

  // Одно издание могло попасть в записи с разной пометой («Нива» — журнал и без пометы).
  // Сводим по названию, тип выбираем самый точный.
  const normName = (s) => s.toLowerCase().replace(/[«»"'.,;:]/g, '').replace(/\s+/g, ' ').trim();
  const byName = new Map();
  for (const r of raw) {
    const key = normName(r.parsed.name);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(r);
  }

  // Похожие названия («Памятка о Сергее Есенине» и «Памятка о Сергее Есенине. 4/X 1895…»)
  // склеиваем в короткое.
  const keys = [...byName.keys()].sort((a, b) => a.length - b.length);
  const canon = new Map();
  for (const k of keys) {
    let target = k;
    for (const c of keys) {
      if (c === k || !k.startsWith(c)) continue;
      const rest = k.slice(c.length);
      // Склеиваем только «хвосты-уточнения» («Памятка… 4/X 1895 — …»), а не
      // самостоятельные названия: «Знамя» и «Знамя труда» — разные газеты.
      if (/^[.\s]*(\d|[IVX]+\b|[-—–])/.test(rest)) { target = c; break; }
    }
    canon.set(k, target);
  }

  const merged = new Map();
  for (const [key, rows] of byName) {
    const k = canon.get(key);
    if (!merged.has(k)) merged.set(k, []);
    merged.get(k).push(...rows);
  }

  const typeRank = { журнал: 5, газета: 4, сборник: 3, книга: 2, периодика: 1 };
  const editions = [];
  const byWork = new Map();

  for (const [, rows] of merged) {
    const types = [...new Set(rows.map((r) => r.parsed.type))];
    let type = types.sort((a, b) => (typeRank[b] || 0) - (typeRank[a] || 0))[0];
    if (types.includes('журнал') && types.includes('газета')) type = 'периодика';
    else if (types.includes('сборник') && types.includes('книга')) type = 'сборник';

    const names = rows.map((r) => r.parsed.name).sort((a, b) => a.length - b.length);
    const ed = { type, name: names[0], slug: slugify(names[0]), years: [], works: [] };
    for (const r of rows) {
      if (r.parsed.year) ed.years.push(r.parsed.year);
      ed.works.push({
        title: r.w.title, slug: r.w.slug, year: r.w.year || r.parsed.year,
        detail: r.parsed.detail, pubYear: r.parsed.year,
      });
    }
    editions.push(ed);
  }

  // Уникальные якоря.
  const seen = new Map();
  for (const ed of editions) {
    const n = seen.get(ed.slug) || 0;
    seen.set(ed.slug, n + 1);
    if (n) ed.slug = `${ed.slug}-${ed.type}`;
  }

  for (const ed of editions) {
    const years = ed.years.filter(Boolean);
    ed.works.sort((a, b) => (a.pubYear || a.year || 0) - (b.pubYear || b.year || 0) || a.title.localeCompare(b.title, 'ru'));
    ed.first = years.length ? Math.min(...years) : null;
    ed.last = years.length ? Math.max(...years) : null;
    ed.count = ed.works.length;
    for (const w of ed.works) byWork.set(w.slug, { type: ed.type, name: ed.name, detail: w.detail, year: w.pubYear, slug: ed.slug });
  }

  editions.sort((a, b) => (a.first || 9999) - (b.first || 9999) || a.name.localeCompare(b.name, 'ru'));
  unknown.sort((a, b) => (a.year || 0) - (b.year || 0) || a.title.localeCompare(b.title, 'ru'));
  return { editions, byWork, unknown };
}
