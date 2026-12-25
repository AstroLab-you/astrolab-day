/* ===== ГЛАВНАЯ ПЛАНЕТА КАРТЫ =====
 *
 * Та же планета, что в разборах: как в natal_chart.py, блок «ДОМИНАНТЫ»
 * (01_Инструменты в хранилище). Главная — первая по сводному баллу:
 *   хозяин карты (управитель знака восхода)              +6
 *   современный хозяин карты (Скорпион, Водолей, Рыбы)    +4
 *   на угле карты (≤5° от восхода, вершины, заката, дна)  +5
 *     иначе в угловом доме 1/4/7/10                       +3
 *   управитель знака Солнца, управитель знака Луны        +3 за каждый
 *   светило (Солнце, Луна)                                +2
 *   в обители или экзальтации (семь классических)         +2
 *   мажорных аспектов с орбом ≤4°                         по 1, не больше 5
 *   стеллиум (3+ планеты в знаке): управитель +2, участники +1
 *   альмутен карты (по Ибн Эзре)                          +3
 *   финальный диспозитор (традиционные управители)        +3
 * При равенстве баллов — порядок Солнце, Луна, Меркурий … Плутон
 * (в Python устойчивая сортировка по этому списку).
 *
 * Без времени рождения (космограмма) хозяин карты, углы и альмутен
 * не считаются — так же, как natal_chart.py с --no-time.
 *
 * Альмутен карты: сумма эссенциальных баллов (обитель 5, экзальтация 4,
 * трипличность 3, терм 2, фас 1) в пяти точках — Солнце, Луна, восход,
 * жребий Фортуны, пренатальная лунация — плюс планета дня +7 и планета
 * часа +6. Для этого здесь свои восход и заход Солнца: в общем
 * интерфейсе эфемерид (eph.ts) нет swe_rise_trans, а считать нужно
 * одинаково в Node и в телефоне. Алгоритм повторяет Swiss Ephemeris
 * (rise_set_fast до 65° широты, перебор с делением пополам — выше),
 * разница с ним — доли секунды (сверка в main-planet.test.ts).
 *
 * Таблицы (управители, экзальтации, трипличности, египетские термы,
 * халдейские фасы) перенесены из natal_chart.py без изменений. Сверка
 * с эталоном — main-planet.test.ts на картах из main-planet.fixture.json.
 */

import { eph, constants as c } from './eph.ts';
import { houseOf, type BodyId, type NatalChart } from './natal.ts';
import { localToUtc } from './time.ts';

type P = 'sun' | 'moon' | 'mercury' | 'venus' | 'mars' | 'jupiter' | 'saturn' | 'uranus' | 'neptune' | 'pluto';

// десять планет в порядке Python (P10): он же решает при равенстве баллов
const P10: P[] = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const TRAD7: P[] = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'];

// управители знаков (по индексу знака 0 = Овен), у Скорпиона, Водолея и Рыб — ещё современный
const RULER: P[] = ['mars', 'venus', 'mercury', 'moon', 'sun', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'saturn', 'jupiter'];
const RULER_MODERN: Partial<Record<number, P>> = { 7: 'pluto', 10: 'uranus', 11: 'neptune' };
const EXALT: Partial<Record<P, number>> = { sun: 0, moon: 1, mercury: 5, venus: 11, mars: 9, jupiter: 3, saturn: 6 };
// трипличность по Дорофею: стихия (знак % 4) → [днём, ночью, соучастник]
const TRIPLICITY: P[][] = [['sun', 'jupiter', 'saturn'], ['venus', 'moon', 'mars'], ['saturn', 'mercury', 'jupiter'], ['venus', 'mars', 'moon']];
// египетские термы: по знаку — [до градуса, управитель]
const TERMS: [number, P][][] = [
  [[6, 'jupiter'], [12, 'venus'], [20, 'mercury'], [25, 'mars'], [30, 'saturn']],
  [[8, 'venus'], [14, 'mercury'], [22, 'jupiter'], [27, 'saturn'], [30, 'mars']],
  [[6, 'mercury'], [12, 'jupiter'], [17, 'venus'], [24, 'mars'], [30, 'saturn']],
  [[7, 'mars'], [13, 'venus'], [19, 'mercury'], [26, 'jupiter'], [30, 'saturn']],
  [[6, 'jupiter'], [11, 'venus'], [18, 'saturn'], [24, 'mercury'], [30, 'mars']],
  [[7, 'mercury'], [17, 'venus'], [21, 'jupiter'], [28, 'mars'], [30, 'saturn']],
  [[6, 'saturn'], [14, 'mercury'], [21, 'jupiter'], [28, 'venus'], [30, 'mars']],
  [[7, 'mars'], [11, 'venus'], [19, 'mercury'], [24, 'jupiter'], [30, 'saturn']],
  [[12, 'jupiter'], [17, 'venus'], [21, 'mercury'], [26, 'saturn'], [30, 'mars']],
  [[7, 'mercury'], [14, 'jupiter'], [22, 'venus'], [26, 'saturn'], [30, 'mars']],
  [[7, 'mercury'], [13, 'venus'], [20, 'jupiter'], [25, 'mars'], [30, 'saturn']],
  [[12, 'venus'], [16, 'jupiter'], [19, 'mercury'], [28, 'mars'], [30, 'saturn']],
];
// халдейские фасы (деканы) с 0° Овна
const FACE_ORDER: P[] = ['mars', 'sun', 'venus', 'mercury', 'moon', 'saturn', 'jupiter'];
// халдейский порядок (часы) и управители дней недели, 0 = понедельник
const CHALDEAN: P[] = ['saturn', 'jupiter', 'mars', 'sun', 'venus', 'mercury', 'moon'];
const WEEKDAY: P[] = ['moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'sun'];
// орбы мажорных аспектов, у Солнца и Луны +2°
const MAJOR_ORB: [number, number][] = [[0, 8], [60, 5], [90, 7], [120, 7], [180, 8]];

const norm = (x: number) => ((x % 360) + 360) % 360;
const signOf = (lon: number) => Math.floor(norm(lon) / 30) % 12;
function orbTo(a: number, b: number, ang: number): number {
  let d = Math.abs(a - b) % 360;
  if (d > 180) d = 360 - d;
  return Math.abs(d - ang);
}
const sep = (a: number, b: number) => orbTo(a, b, 0);

function termRuler(lon: number): P {
  const d = norm(lon) % 30;
  for (const [end, p] of TERMS[signOf(lon)]) if (d < end) return p;
  return TERMS[signOf(lon)][4][1];
}
const faceRuler = (lon: number): P => FACE_ORDER[Math.floor(norm(lon) / 10) % 7];

// сумма эссенциальных достоинств планеты в градусе (минусы альмутену не нужны)
function essentialPlus(p: P, lon: number, day: boolean): number {
  const s = signOf(lon);
  let sum = 0;
  if (RULER[s] === p) sum += 5;
  if (EXALT[p] === s) sum += 4;
  if (TRIPLICITY[s % 4][day ? 0 : 1] === p) sum += 3;
  if (termRuler(lon) === p) sum += 2;
  if (faceRuler(lon) === p) sum += 1;
  return sum;
}

/* ===== ВОСХОД И ЗАХОД СОЛНЦА (для планет дня и часа) ===== */

// Как swe_rise_trans без флагов: верхний край диска, рефракция при 1013.25 гПа
// и 0 °C. Рефракция на горизонте = swe_refrac_extended(0.000001, 0, 1013.25, 0,
// 0.0065, SE_APP_TO_TRUE): видимая высота 0 ↔ истинная −0.6123°.
const REFR_HORIZON = 0.6123253198237214;
const SUN_RADIUS_AU = 1392000000.0 / 2 / 1.49597870700e+11;
const RAD = Math.PI / 180;

function sunEquatorial(t: number) {
  const r = eph().calc_ut(t, c.SE_SUN, c.SEFLG_SWIEPH | c.SEFLG_EQUATORIAL);
  return { ra: r.data[0], dec: r.data[1], dist: r.data[2] };
}
// Swiss Ephemeris берёт Солнце топоцентрическим (из точки наблюдателя): высота
// ниже геоцентрической на суточный параллакс ≈ 8.8″. Без поправки восход
// за полярным кругом, где Солнце идёт по горизонту полого, уезжает на минуты.
const EARTH_RADIUS_AU = 6378136.6 / 1.49597870700e+11;
// ARMC = видимое звёздное время × 15 + долгота (как swe_sidtime в swe_azalt)
const armcAt = (t: number, lon: number) => eph().houses_ex2(t, 0, 0, lon, 'E').data.points[2];
// истинная (без рефракции) топоцентрическая высота центра Солнца
function trueAlt(t: number, ra: number, dec: number, dist: number, lat: number, lon: number): number {
  const ha = (armcAt(t, lon) - ra) * RAD;
  const h = Math.asin(Math.sin(lat * RAD) * Math.sin(dec * RAD) + Math.cos(lat * RAD) * Math.cos(dec * RAD) * Math.cos(ha));
  return (h - Math.asin(EARTH_RADIUS_AU / dist) * Math.cos(h)) / RAD;
}
// высота верхнего края над видимым горизонтом: 0 — момент восхода/захода
function limbAlt(t: number, lat: number, lon: number): number {
  const s = sunEquatorial(t);
  return trueAlt(t, s.ra, s.dec, s.dist, lat, lon) + Math.asin(SUN_RADIUS_AU / s.dist) / RAD + REFR_HORIZON;
}

// Быстрый метод Swiss Ephemeris (rise_set_fast): оценка по полудуге и два шага Ньютона.
function riseSetFast(t0: number, set: boolean, lat: number, lon: number): number {
  let tjd = t0, second = false;
  for (;;) {
    const x = sunEquatorial(tjd);
    let sda = -Math.tan(lat * RAD) * Math.tan(x.dec * RAD);
    sda = sda >= 1 ? 10 : sda <= -1 ? 180 : Math.acos(sda) / RAD;
    const md = norm(x.ra - armcAt(tjd, lon));
    let dmd = norm(md - norm(sda * (set ? -1 : 1)));
    if (dmd > 358) dmd -= 360;
    let tr = tjd + dmd / 360;
    for (let i = 0; i < 2; i++) {
      const y = sunEquatorial(tr);
      const rdi = Math.asin(SUN_RADIUS_AU / y.dist) / RAD + REFR_HORIZON;
      const a1 = trueAlt(tr, y.ra, y.dec, y.dist, lat, lon), a2 = trueAlt(tr + 0.001, y.ra, y.dec, y.dist, lat, lon);
      let dt = (a1 + rdi) / (a2 - a1) / 1000;
      dt = Math.max(-0.1, Math.min(0.1, dt));
      tr -= dt;
    }
    if (tr < t0 && !second) { tjd += 0.5; second = true; continue; }
    return tr;
  }
}

// Медленный метод (выше 65° широты), как swe_rise_trans_true_hor: высота в окне
// 28 часов от t − 2 ч, в ряд вставлены точки наибольшей и наименьшей высоты —
// иначе пропадёт короткое касание горизонта у границы полярной ночи (Солнце
// выглядывает на несколько минут). Первое пересечение после t; нет его —
// полярный день или ночь.
function riseSetSlow(t: number, set: boolean, lat: number, lon: number): number | null {
  const step = 1 / 144, n = 168;   // шаг 10 минут
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) { const ti = t - 1 / 12 + i * step; pts.push([ti, limbAlt(ti, lat, lon)]); }
  for (let i = 1; i < n; i++) {
    const [a, b, d] = [pts[i - 1][1], pts[i][1], pts[i + 1][1]];
    const sign = b > a && b > d ? 1 : b < a && b < d ? -1 : 0;
    if (!sign) continue;
    // экстремум золотым сечением между соседними точками
    let lo = pts[i - 1][0], hi = pts[i + 1][0];
    for (let k = 0; k < 40; k++) {
      const m1 = hi - (hi - lo) / 1.618033988749895, m2 = lo + (hi - lo) / 1.618033988749895;
      if (sign * limbAlt(m1, lat, lon) > sign * limbAlt(m2, lat, lon)) hi = m2; else lo = m1;
    }
    const te = (lo + hi) / 2;
    pts.push([te, limbAlt(te, lat, lon)]);
  }
  pts.sort((x, y) => x[0] - y[0]);
  for (let i = 1; i < pts.length; i++) {
    const [ta, ha] = pts[i - 1], [tb, hb] = pts[i];
    if (!(ha * hb < 0) || (set ? ha < hb : ha > hb)) continue;
    let lo = ta, hi = tb, hlo = ha;
    for (let k = 0; k < 30; k++) {
      const m = (lo + hi) / 2, hm = limbAlt(m, lat, lon);
      if (hm * hlo <= 0) hi = m; else { lo = m; hlo = hm; }
    }
    const r = (lo + hi) / 2;
    if (r > t) return r;
  }
  return null;
}

function nextRiseSet(t: number, set: boolean, lat: number, lon: number): number | null {
  return Math.abs(lat) <= 65 ? riseSetFast(t, set, lat, lon) : riseSetSlow(t, set, lat, lon);
}

const dayOfWeek = (jd: number) => ((Math.floor(jd - 2433282 - 1.5) % 7) + 7) % 7;   // swe_day_of_week, 0 = понедельник

// Планета дня (сутки от восхода Солнца) и планета часа (неравные часы).
function dayHourRulers(jd: number, lat: number, lon: number, tz: number): { day: P; hour: P } | null {
  let rise: number | null = null, t = jd - 1.2;
  for (;;) {
    const r = nextRiseSet(t, false, lat, lon);
    if (r === null || r > jd) break;
    rise = r; t = r + 0.01;
  }
  if (rise === null) return null;
  const sset = nextRiseSet(rise + 0.01, true, lat, lon);
  const rise2 = nextRiseSet(rise + 0.01, false, lat, lon);
  if (sset === null || rise2 === null || !(rise2 > sset)) return null;
  const day = WEEKDAY[dayOfWeek(rise + tz / 24)];
  const k = jd < sset ? Math.trunc((jd - rise) / ((sset - rise) / 12)) : 12 + Math.trunc((jd - sset) / ((rise2 - sset) / 12));
  return { day, hour: CHALDEAN[(CHALDEAN.indexOf(day) + k) % 7] };
}

/* ===== ПРЕНАТАЛЬНАЯ ЛУНАЦИЯ ===== */

// Последнее новолуние или полнолуние до рождения — деление пополам, как в Python.
// У полнолуния берётся градус того светила, что было над горизонтом.
function prenatalLunation(jd: number, sun: number, moon: number, lat: number, lon: number): number {
  const lonAt = (t: number, ipl: number) => eph().calc_ut(t, ipl, c.SEFLG_SWIEPH).data[0];
  const half = (t: number) => Math.floor(norm(lonAt(t, c.SE_MOON) - lonAt(t, c.SE_SUN)) / 180);
  const k0 = Math.floor(norm(moon - sun) / 180);
  let t1 = jd;
  while (half(t1 - 0.5) === k0) t1 -= 0.5;
  let t0 = t1 - 0.5;
  for (let i = 0; i < 50; i++) {
    const m = (t0 + t1) / 2;
    if (half(m) === k0) t1 = m; else t0 = m;
  }
  const syz = (t0 + t1) / 2;
  const sMoon = lonAt(syz, c.SE_MOON);
  if (k0 === 0) return sMoon;
  // Плацидус, за полярным кругом — Порфирий (как _houses.py)
  let h = eph().houses_ex2(syz, 0, lat, lon, 'P');
  if (h.flag !== c.OK) h = eph().houses_ex2(syz, 0, lat, lon, 'O');
  return houseOf(sMoon, h.data.houses.slice(0, 12)) >= 7 ? sMoon : lonAt(syz, c.SE_SUN);
}

/* ===== СВОДНЫЙ БАЛЛ ===== */

export type MainPlanetScores = {
  main: BodyId;
  ranked: { id: BodyId; score: number; parts: [string, number][] }[];   // все 10, по убыванию
  almuten: BodyId | null;
  finalDispositor: BodyId | null;
  dayRuler: BodyId | null;
  hourRuler: BodyId | null;
};

export function mainPlanetScores(natal: NatalChart): MainPlanetScores {
  const lonOf = {} as Record<P, number>, houseOfP = {} as Record<P, number | null>;
  for (const p of P10) {
    const b = natal.bodies.find(x => x.id === p);
    if (!b) throw new Error(`В карте нет планеты ${p}`);
    lonOf[p] = b.longitude; houseOfP[p] = b.house;
  }
  const timeKnown = !!(natal.angles && natal.houses);
  const sun = lonOf.sun, moon = lonOf.moon;
  const dom = Object.fromEntries(P10.map(p => [p, [] as [string, number][]])) as Record<P, [string, number][]>;

  // мажорные аспекты (как MAJ в Python): пара может дать только один аспект
  const maj: { o: number; a: P; b: P }[] = [];
  for (let i = 0; i < P10.length; i++) for (let j = i + 1; j < P10.length; j++) {
    const a = P10[i], b = P10[j];
    for (const [ang, orb] of MAJOR_ORB) {
      const o = orbTo(lonOf[a], lonOf[b], ang);
      if (o <= orb + (a === 'sun' || a === 'moon' || b === 'sun' || b === 'moon' ? 2 : 0)) maj.push({ o, a, b });
    }
  }

  // финальный диспозитор по традиционным управителям: все цепочки «в чьём знаке стоит»
  // сходятся к одной планете в своём знаке (кольцо взаимной рецепции — финального нет)
  let finalDispositor: P | null = null;
  {
    const finals = new Set<P | null>();
    for (const p of P10) {
      let cur = p;
      const seen = new Set<P>([p]);
      for (let k = 0; k < 12; k++) {
        const nx = RULER[signOf(lonOf[cur])];
        if (nx === cur) { finals.add(cur); break; }
        if (seen.has(nx)) { finals.add(null); break; }
        seen.add(nx); cur = nx;
      }
    }
    const fin = [...finals].filter((f): f is P => f !== null);
    if (finals.size === 1 && fin.length) finalDispositor = fin[0];
  }

  let almuten: P | null = null, rulers: { day: P; hour: P } | null = null;
  if (timeKnown) {
    const asc = natal.angles!.asc.longitude, mc = natal.angles!.mc.longitude;
    const dsc = norm(asc + 180), ic = norm(mc + 180);
    const H = houseOfP as Record<P, number>;
    const day = H.sun >= 7;   // Солнце над горизонтом — дневная карта
    const { latitude: lat, longitude: lon, timeZone, utcOffset } = natal.input.place;
    const tz = localToUtc(natal.input.birth, timeZone, utcOffset).offsetSeconds / 3600;
    const jd = natal.time.jdUT;

    // альмутен карты (Ибн Эзра)
    const pf = day ? norm(asc + moon - sun) : norm(asc + sun - moon);
    const syz = prenatalLunation(jd, sun, moon, lat, lon);
    const alm = Object.fromEntries(TRAD7.map(p => [p, 0])) as Record<P, number>;
    for (const l of [sun, moon, asc, pf, syz]) for (const p of TRAD7) alm[p] += essentialPlus(p, l, day);
    rulers = dayHourRulers(jd, lat, lon, tz);
    // В Python «if day_ruler:» и «if hour_ruler:», а номер Солнца в swisseph — 0:
    // Солнце планетой дня или часа баллов не получает. Повторяем один в один.
    if (rulers && rulers.day !== 'sun') alm[rulers.day] += 7;
    if (rulers && rulers.hour !== 'sun') alm[rulers.hour] += 6;
    almuten = TRAD7.reduce((best, p) => (alm[p] > alm[best] ? p : best), TRAD7[0]);

    const ascSign = signOf(asc);
    dom[RULER[ascSign]].push(['хозяин карты', 6]);
    const modern = RULER_MODERN[ascSign];
    if (modern) dom[modern].push(['соврем. хозяин карты', 4]);
    for (const p of P10) {
      const near = Math.min(...[asc, mc, dsc, ic].map(v => sep(lonOf[p], v)));
      if (near <= 5) dom[p].push(['на угле (≤5°)', 5]);
      else if ([1, 4, 7, 10].includes(H[p])) dom[p].push(['угловой сектор', 3]);
    }
  }
  dom[RULER[signOf(sun)]].push(['управитель знака Солнца', 3]);
  dom[RULER[signOf(moon)]].push(['управитель знака Луны', 3]);
  dom.sun.push(['светило', 2]); dom.moon.push(['светило', 2]);
  // обитель или экзальтация (DIGNITY в Python: обитель = знак, где планета управитель)
  for (const p of TRAD7) {
    const s = signOf(lonOf[p]);
    if (RULER[s] === p || EXALT[p] === s) dom[p].push(['в достоинстве', 2]);
  }
  for (const p of P10) {
    const n = maj.filter(m => (m.a === p || m.b === p) && m.o <= 4).length;
    if (n) dom[p].push([`тесных/рабочих аспектов ${n}`, Math.min(n, 5)]);
  }
  for (let s = 0; s < 12; s++) {
    const lst = P10.filter(p => signOf(lonOf[p]) === s);
    if (lst.length >= 3) {
      dom[RULER[s]].push(['управитель стеллиума', 2]);
      for (const p of lst) dom[p].push(['в стеллиуме', 1]);
    }
  }
  if (almuten) dom[almuten].push(['альмутен карты', 3]);
  if (finalDispositor) dom[finalDispositor].push(['финальный диспозитор', 3]);

  const score = (p: P) => dom[p].reduce((s, [, v]) => s + v, 0);
  // Array.prototype.sort устойчива: при равенстве остаётся порядок P10, как sorted() в Python
  const ranked = [...P10].sort((a, b) => score(b) - score(a)).map(p => ({ id: p as BodyId, score: score(p), parts: dom[p] }));
  return {
    main: ranked[0].id, ranked, almuten, finalDispositor,
    dayRuler: rulers?.day ?? null, hourRuler: rulers?.hour ?? null,
  };
}

export function mainPlanet(natal: NatalChart): BodyId {
  return mainPlanetScores(natal).main;
}
