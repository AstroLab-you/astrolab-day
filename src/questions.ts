/* ===== «ВОПРОСЫ О ТЕБЕ»: ОТВЕТ ПО КАРТЕ =====
 *
 * Каталог готовых вопросов (app/questions.json — его собирает скрипт из
 * базы знаний, руками файл не правят). У каждого вопроса два слота: слот
 * говорит, какой фактор карты выбирает кусок текста (Венера по знаку,
 * Сатурн по дому, хозяин 7-го дома по дому…), а в куске — готовый абзац
 * под каждое значение. Ответ = кусок первого слота + кусок второго.
 *
 * Здесь только чистые функции, без DOM: экран дня (day.html) получает их
 * сборкой esbuild (app/www/questions.js), тесты — напрямую.
 *
 * Данные карты — те же, что в прогнозе (forecast.natal): оси с signIndex,
 * 12 начал домов с signIndex, планеты с sign и house. Поле main (id главной
 * планеты) добавлено позже; у старого сохранённого прогноза его нет —
 * тогда вопрос про главную планету не отвечается (answer → null), и экран
 * его скрывает.
 */

/* ===== ФОРМАТ БИБЛИОТЕКИ ===== */

export type Factor =
  | { kind: 'sign'; point: string }        // знак планеты или оси → '0'…'11'
  | { kind: 'house'; point: string }       // дом планеты → '1'…'12'
  | { kind: 'cusp'; house: number }        // знак на начале дома N → '0'…'11'
  | { kind: 'rulerHouse'; house: number }  // дом, где стоит хозяин знака на начале дома N → '1'…'12'
  | { kind: 'main' }                       // главная планета → её id
  | { kind: 'mainHouse' };                 // дом главной планеты → '1'…'12'

export type Slot = { factor: Factor; title: string; pieces: Record<string, string> };
export type Question = {
  n: number; id: string; tab: string; text: string;
  slots: Slot[];
  bridge: { text: string; product: string };
};
export type Library = {
  version: string;
  tabs: { id: string; title: string }[];
  signsIn: string[];        // «в Овне», «во Льве»… — 12 знаков в предложном падеже
  questions: Question[];
};

/* ===== ДАННЫЕ КАРТЫ ===== подмножество forecast.natal, которого хватает */

export type NatalLite = {
  angles?: Partial<Record<'asc' | 'mc' | 'dsc' | 'ic', { signIndex: number }>> | null;
  houses?: { signIndex: number }[] | null;
  bodies: { id: string; sign: number; house: number | null }[];
  main?: string | null;
};

export type Answer = {
  text: string;      // кусок A + пробел + кусок B
  bracket: string;   // откуда ответ, обычными словами: «Венера в Скорпионе, 8-й дом; Луна в Тельце, 2-й дом»
  bridge: { text: string; product: string };
  keys: string[];    // ключи кусков по слотам — для отметки голоса в телефоне (на сервер не уходят)
};

/* ===== СПРАВОЧНИКИ ===== */

// Традиционные хозяева знаков — тот же порядок, что RULER в src/forecast.ts
export const RULER = ['mars', 'venus', 'mercury', 'moon', 'sun', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'saturn', 'jupiter'];
const ANGLES = ['asc', 'mc', 'dsc', 'ic'] as const;
const PLANET: Record<string, string> = {
  sun: 'Солнце', moon: 'Луна', mercury: 'Меркурий', venus: 'Венера', mars: 'Марс',
  jupiter: 'Юпитер', saturn: 'Сатурн', uranus: 'Уран', neptune: 'Нептун', pluto: 'Плутон',
};
// оси — словами, как в экране дня: без «Асцендента» и «MC»
const ANGLE_WORD: Record<string, string> = { asc: 'восход', mc: 'вершина', dsc: 'закат', ic: 'дно карты' };

// «8-й дом», «в 3-м доме», «7-го дома»: у порядковых числительных
// мужского рода окончание одно на все номера
const houseNom = (h: number) => `${h}-й дом`;
const houseIn = (h: number) => `в ${h}-м доме`;
const houseGen = (h: number) => `${h}-го дома`;

const isAngle = (p: string): p is typeof ANGLES[number] => (ANGLES as readonly string[]).includes(p);
const validSign = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 11;
const validHouse = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 1 && (x as number) <= 12;

/* ===== КЛЮЧ КУСКА ===== */

const bodyOf = (natal: NatalLite, id: string) => natal.bodies.find(b => b.id === id) ?? null;
const signOf = (natal: NatalLite, point: string): number | null => {
  const s = isAngle(point) ? natal.angles?.[point]?.signIndex : bodyOf(natal, point)?.sign;
  return validSign(s) ? s : null;
};
const houseOfBody = (natal: NatalLite, id: string): number | null => {
  const h = bodyOf(natal, id)?.house;
  return validHouse(h) ? h : null;
};
const cuspSign = (natal: NatalLite, house: number): number | null => {
  const s = natal.houses?.[house - 1]?.signIndex;
  return validSign(s) ? s : null;
};
const rulerOf = (natal: NatalLite, house: number): string | null => {
  const s = cuspSign(natal, house);
  return s == null ? null : RULER[s];
};

/** Ключ куска для фактора: '0'…'11' для знака, '1'…'12' для дома, id для главной планеты; null — данных нет */
export function factorKey(f: Factor, natal: NatalLite): string | null {
  let v: number | string | null = null;
  switch (f.kind) {
    case 'sign': v = signOf(natal, f.point); break;
    case 'house': v = houseOfBody(natal, f.point); break;
    case 'cusp': v = cuspSign(natal, f.house); break;
    case 'rulerHouse': { const r = rulerOf(natal, f.house); v = r && houseOfBody(natal, r); break; }
    case 'main': v = natal.main && PLANET[natal.main] ? natal.main : null; break;
    case 'mainHouse': v = natal.main ? houseOfBody(natal, natal.main) : null; break;
  }
  return v == null ? null : String(v);
}

/* ===== СКОБКА: ОТКУДА ОТВЕТ ===== */

// Один объект карты — одна часть скобки. Венера по знаку и Венера по дому
// в одном вопросе — одна «Венера в Скорпионе, 11-й дом», а не две.
type Part = { obj: string; sign?: number; house?: number; label?: string };

function partOf(f: Factor, natal: NatalLite): Part | null {
  switch (f.kind) {
    case 'sign': {
      const sign = signOf(natal, f.point);
      if (sign == null) return null;
      if (isAngle(f.point)) return { obj: f.point, sign };
      const house = houseOfBody(natal, f.point);
      return { obj: f.point, sign, ...(house != null ? { house } : {}) };
    }
    case 'house': {
      const house = houseOfBody(natal, f.point);
      return house == null ? null : { obj: f.point, house };
    }
    case 'cusp': {
      const sign = cuspSign(natal, f.house);
      return sign == null ? null : { obj: 'cusp' + f.house, sign, label: houseNom(f.house) };
    }
    case 'rulerHouse': {
      const r = rulerOf(natal, f.house), house = r ? houseOfBody(natal, r) : null;
      if (house == null) return null;
      return { obj: 'ruler' + f.house, house, label: f.house === 1 ? 'хозяин карты' : `хозяин ${houseGen(f.house)}` };
    }
    case 'main':
    case 'mainHouse': {
      if (!natal.main || !PLANET[natal.main]) return null;
      const house = houseOfBody(natal, natal.main);
      if (f.kind === 'mainHouse' && house == null) return null;
      return { obj: 'main', ...(house != null ? { house } : {}) };
    }
  }
}

function partText(p: Part, signsIn: string[], natal: NatalLite): string {
  if (p.obj === 'main') return `главная планета — ${PLANET[natal.main!]}${p.house != null ? ', ' + houseNom(p.house) : ''}`;
  if (p.label && p.sign != null) return `${p.label} ${signsIn[p.sign]}`;            // «5-й дом в Тельце»
  if (p.label && p.house != null) return `${p.label} ${houseIn(p.house)}`;          // «хозяин 7-го дома в 3-м доме»
  if (isAngle(p.obj)) return `${ANGLE_WORD[p.obj]} ${signsIn[p.sign!]}`;            // «закат в Козероге»
  const name = PLANET[p.obj] ?? p.obj;
  if (p.sign != null) return `${name} ${signsIn[p.sign]}${p.house != null ? ', ' + houseNom(p.house) : ''}`;
  return `${name} ${houseIn(p.house!)}`;                                             // «Сатурн в 4-м доме»
}

export function bracketOf(q: Question, natal: NatalLite, signsIn: string[]): string | null {
  const parts: Part[] = [];
  for (const s of q.slots) {
    const p = partOf(s.factor, natal);
    if (!p) return null;
    const same = parts.find(x => x.obj === p.obj);
    if (same) { if (p.sign != null) same.sign = p.sign; if (p.house != null) same.house = p.house; }
    else parts.push(p);
  }
  const t = parts.map(p => partText(p, signsIn, natal)).join('; ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/* ===== ОТВЕТ ===== */

/** Ответ на вопрос по карте; null — не хватает данных (нет домов, нет главной планеты, нет куска) */
export function answer(q: Question, natal: NatalLite | null | undefined, lib: Pick<Library, 'signsIn'>): Answer | null {
  if (!natal || !Array.isArray(natal.bodies)) return null;
  const keys: string[] = [], texts: string[] = [];
  for (const s of q.slots) {
    const k = factorKey(s.factor, natal);
    const piece = k == null ? undefined : s.pieces[k];
    if (k == null || !piece) return null;
    keys.push(k); texts.push(piece.trim());
  }
  const bracket = bracketOf(q, natal, lib.signsIn);
  if (!bracket) return null;
  return { text: texts.join(' '), bracket, bridge: q.bridge, keys };
}

/* ===== СКОЛЬКО ВОПРОСОВ ДОСТУПНО =====
 * 3 сразу, затем +1 в каждый следующий календарный день; неиспользованные
 * копятся. Уже открытые ответы открываются снова бесплатно и в счёт не идут.
 * first — день, когда экран открыли впервые (ГГГГ-ММ-ДД, по часам телефона).
 * Часы перевели назад — новых не прибавляется, но и открытое не отнимается. */
export const START_QUESTIONS = 3;

export function daysBetween(from: string, to: string): number {
  const a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10));
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 86_400_000) : 0;
}

export function questionsLeft(first: string, today: string, openedCount: number): number {
  return Math.max(0, START_QUESTIONS + Math.max(0, daysBetween(first, today)) - openedCount);
}
