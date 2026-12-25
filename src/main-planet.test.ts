/* ===== ГЛАВНАЯ ПЛАНЕТА = КАК В РАЗБОРАХ =====
 *
 *   node --test src/*.test.ts
 *
 * main-planet.fixture.json — ответы эталона natal_chart.py (блок «ДОМИНАНТЫ»)
 * на 60 картах со временем (1950–2012, Россия от Калининграда до
 * Владивостока, Мурманск и Норильск за полярным кругом, Берлин, Нью-Йорк,
 * Буэнос-Айрес, Сидней, Дели) и 6 без времени. Требуется совпадение главной
 * планеты, первых четырёх баллов и альмутена карты.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sweph from 'sweph';
import './eph-node.ts';
import { calculateNatal, type NatalInput } from './natal.ts';
import { mainPlanet, mainPlanetScores } from './main-planet.ts';

type Case = { label: string; input: NatalInput; main: string; top4: [string, number][]; almuten: string | null };
const { cases } = JSON.parse(readFileSync(new URL('./main-planet.fixture.json', import.meta.url), 'utf8')) as { cases: Case[] };

test('главная планета совпадает с natal_chart.py на всех картах эталона', () => {
  const miss = cases.filter(cs => mainPlanet(calculateNatal(cs.input)) !== cs.main).map(cs => cs.label);
  assert.deepEqual(miss, []);
  assert.ok(cases.filter(cs => cs.input.timeKnown !== false).length >= 60);
});

test('первые четыре балла и альмутен карты — как в эталоне', () => {
  for (const cs of cases) {
    const s = mainPlanetScores(calculateNatal(cs.input));
    assert.deepEqual(s.ranked.slice(0, 4).map(r => [r.id, r.score]), cs.top4, cs.label);
    assert.equal(s.almuten, cs.almuten, cs.label);
  }
});

test('восход и заход Солнца — как swe_rise_trans (до секунды, и за полярным кругом)', () => {
  // свой расчёт восхода нужен, потому что в WASM-интерфейсе нет swe_rise_trans;
  // проверяем через планеты дня и часа на сетке дат и широт против нативного пакета
  const CHALDEAN = ['saturn', 'jupiter', 'mars', 'sun', 'venus', 'mercury', 'moon'];
  const WEEKDAY = ['moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'sun'];
  let checked = 0;
  for (const lat of [-45, 0, 40, 55.75, 64.9, 66.5, 68.96, 71]) {
    for (let m = 1; m <= 12; m += 1) {
      const input: NatalInput = { birth: { year: 1990, month: m, day: 7 + m, hour: (m * 5) % 24, minute: 17 }, place: { latitude: lat, longitude: 37.6, utcOffset: 3 } };
      const natal = calculateNatal(input);
      const s = mainPlanetScores(natal);
      // ожидание по нативному swe_rise_trans тем же порядком, что в natal_chart.py
      const jd = natal.time.jdUT, geo: [number, number, number] = [37.6, lat, 0];
      const nxt = (t: number, rsmi: number) => { const r = sweph.rise_trans(t, 0, null, 2, rsmi, geo, 0, 0); return r.flag === 0 ? r.data : null; };
      let rise: number | null = null, t = jd - 1.2;
      for (;;) { const r = nxt(t, 1); if (r === null || r > jd) break; rise = r; t = r + 0.01; }
      const sset = rise ? nxt(rise + 0.01, 2) : null, rise2 = rise ? nxt(rise + 0.01, 1) : null;
      let day: string | null = null, hour: string | null = null;
      if (rise && sset && rise2 && rise2 > sset) {
        day = WEEKDAY[sweph.day_of_week(rise + 3 / 24)];
        const k = jd < sset ? Math.trunc((jd - rise) / ((sset - rise) / 12)) : 12 + Math.trunc((jd - sset) / ((rise2 - sset) / 12));
        hour = CHALDEAN[(CHALDEAN.indexOf(day) + k) % 7];
      }
      assert.deepEqual([s.dayRuler, s.hourRuler], [day, hour], `широта ${lat}, ${input.birth.month}/${input.birth.day}`);
      checked++;
    }
  }
  assert.equal(checked, 96);
});

test('без времени рождения: без хозяина карты, углов и альмутена', () => {
  const s = mainPlanetScores(calculateNatal({ birth: { year: 1985, month: 5, day: 10, hour: 0, minute: 0 }, timeKnown: false, place: { latitude: 55.75, longitude: 37.62, timeZone: 'Europe/Moscow' } }));
  assert.equal(s.almuten, null);
  assert.equal(s.dayRuler, null);
  assert.ok(s.ranked.every(r => r.parts.every(([n]) => !/хозяин карты|угл/.test(n))));
});
