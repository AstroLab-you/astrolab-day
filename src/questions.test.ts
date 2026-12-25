/* ===== «ВОПРОСЫ О ТЕБЕ»: СБОРКА ОТВЕТА =====
 * Библиотека — настоящая (app/questions.json), карты — контрольные из
 * cases.ts через тот же buildForecast, что в телефоне. Проверяется: все
 * вопросы отвечаются на каждой карте с домами, ключи кусков в библиотеке
 * полные, скобка собирается обычным русским, лимит вопросов считает дни. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './eph-node.ts';
import { buildForecast } from './forecast.ts';
import { CASES } from './cases.ts';
import { answer, bracketOf, factorKey, questionsLeft, RULER, type Library, type NatalLite, type Question } from './questions.ts';

const LIB: Library = JSON.parse(readFileSync(new URL('../app/questions.json', import.meta.url), 'utf8'));
const PLANETS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];

// Москва 1990, Петербург 1975, Буэнос-Айрес 2001, Мурманск 1985 (Порфирий за полярным кругом)
const PICK = [0, 1, 5, 4];
const charts: { label: string; natal: NatalLite }[] = PICK.map(i => {
  const f = buildForecast({ natal: CASES[i].input, nowTz: 'Europe/Moscow', today: '2026-12-23' });
  const natal = f.natal as unknown as NatalLite;
  // главную планету считает движок (поле main); пока его нет — подставляем
  // хозяина восходящего знака: тесту важно, что вопрос собирается
  return { label: CASES[i].label, natal: { ...natal, main: natal.main ?? RULER[natal.angles!.asc!.signIndex] } };
});

test('библиотека: 24 вопроса, у каждого 2 слота и полный набор кусков', () => {
  assert.equal(LIB.questions.length, 24);
  assert.equal(LIB.signsIn.length, 12);
  const tabs = new Set(LIB.tabs.map(t => t.id));
  for (const q of LIB.questions) {
    assert.match(q.id, /^q\d{2}$/);
    assert.ok(tabs.has(q.tab), `${q.id}: вкладка ${q.tab}`);
    assert.equal(q.slots.length, 2, q.id);
    assert.ok(q.bridge.text && /^[a-z_]+$/.test(q.bridge.product), `${q.id}: мост`);
    for (const s of q.slots) {
      const k = s.factor.kind;
      const want = k === 'main' ? PLANETS
        : k === 'house' || k === 'rulerHouse' || k === 'mainHouse' ? Array.from({ length: 12 }, (_, i) => String(i + 1))
        : Array.from({ length: 12 }, (_, i) => String(i));
      assert.deepEqual(Object.keys(s.pieces).sort(), want.slice().sort(), `${q.id}: ключи слота «${s.title}»`);
      for (const w of want) assert.ok(s.pieces[w].trim().length > 40, `${q.id}/${w}: кусок пустой`);
    }
  }
});

test('на каждой карте все 24 вопроса дают ответ и скобку', () => {
  for (const { label, natal } of charts) {
    for (const q of LIB.questions) {
      const a = answer(q, natal, LIB);
      assert.ok(a, `${label}: ${q.id} без ответа`);
      assert.equal(a.text, `${q.slots[0].pieces[a.keys[0]].trim()} ${q.slots[1].pieces[a.keys[1]].trim()}`);
      assert.ok(a.bracket.length > 5 && !a.bracket.includes('undefined') && !a.bracket.includes('null'), `${label}: ${q.id} скобка «${a.bracket}»`);
      assert.match(a.bracket, /^[А-ЯЁ0-9]/, `${q.id}: скобка с заглавной`);
      assert.deepEqual(a.bridge, q.bridge);
    }
  }
});

test('без главной планеты вопрос 11 не отвечается, остальные — да', () => {
  const natal = { ...charts[0].natal, main: undefined };
  for (const q of LIB.questions) {
    const a = answer(q, natal, LIB);
    if (q.slots.some(s => s.factor.kind === 'main' || s.factor.kind === 'mainHouse')) assert.equal(a, null, q.id);
    else assert.ok(a, q.id);
  }
});

test('без домов (время рождения неизвестно) — null, а не падение', () => {
  const natal = { ...charts[0].natal, angles: null, houses: null, bodies: charts[0].natal.bodies.map(b => ({ ...b, house: null })) };
  assert.equal(answer(LIB.questions[0], natal, LIB), null);
  assert.equal(answer(LIB.questions[0], null, LIB), null);
});

// Синтетическая карта — чтобы скобка проверялась на заранее известных положениях
const SYN: NatalLite = {
  angles: { asc: { signIndex: 4 }, mc: { signIndex: 1 }, dsc: { signIndex: 10 }, ic: { signIndex: 7 } },
  // начала домов: Лев, Дева, Весы, Скорпион, Стрелец, Козерог, Водолей, Рыбы, Овен, Телец, Близнецы, Рак
  houses: Array.from({ length: 12 }, (_, i) => ({ signIndex: (4 + i) % 12 })),
  bodies: [
    { id: 'sun', sign: 0, house: 9 }, { id: 'moon', sign: 1, house: 10 }, { id: 'mercury', sign: 11, house: 8 },
    { id: 'venus', sign: 7, house: 4 }, { id: 'mars', sign: 9, house: 6 }, { id: 'jupiter', sign: 3, house: 12 },
    { id: 'saturn', sign: 9, house: 6 }, { id: 'uranus', sign: 9, house: 6 }, { id: 'neptune', sign: 9, house: 6 }, { id: 'pluto', sign: 7, house: 4 },
  ],
  main: 'saturn',
};
const Q = (id: string) => LIB.questions.find(q => q.id === id)!;

test('скобка — обычным русским', () => {
  const b = (id: string) => bracketOf(Q(id), SYN, LIB.signsIn);
  // планета по знаку — с домом; та же планета по дому не повторяется
  assert.equal(b('q02'), 'Венера в Скорпионе, 4-й дом; Луна в Тельце, 10-й дом');
  assert.equal(b('q10'), 'Венера в Скорпионе, 4-й дом');
  assert.equal(b('q03'), 'Луна в Тельце, 10-й дом; Венера в 4-м доме');
  assert.equal(b('q09'), 'Луна в Тельце, 10-й дом; Сатурн в 6-м доме');
  // оси, начало дома, хозяин дома: 7-й дом в Водолее → Сатурн → 6-й дом
  assert.equal(b('q01'), 'Закат в Водолее; хозяин 7-го дома в 6-м доме');
  assert.equal(b('q15'), '5-й дом в Стрельце; Венера в 4-м доме');
  assert.equal(b('q16'), 'Вершина в Тельце; хозяин 10-го дома в 4-м доме');
  assert.equal(b('q22'), 'Восход во Льве; хозяин карты в 9-м доме');
  assert.equal(b('q23'), 'Луна в Тельце, 10-й дом; дно карты в Скорпионе');
  assert.equal(b('q11'), 'Главная планета — Сатурн, 6-й дом');
});

test('ключи кусков — по традиционным хозяевам', () => {
  // 2-й дом в Деве → Меркурий → 8-й дом
  assert.equal(factorKey({ kind: 'rulerHouse', house: 2 }, SYN), '8');
  assert.equal(factorKey({ kind: 'cusp', house: 6 }, SYN), '9');
  assert.equal(factorKey({ kind: 'main' }, SYN), 'saturn');
  assert.equal(factorKey({ kind: 'mainHouse' }, SYN), '6');
  const a = answer(Q('q17'), SYN, LIB)!;
  assert.deepEqual(a.keys, ['5', '8']);
  assert.equal(a.bracket, '2-й дом в Деве; хозяин 2-го дома в 8-м доме');
  assert.equal(a.text, `${Q('q17').slots[0].pieces['5'].trim()} ${Q('q17').slots[1].pieces['8'].trim()}`);
});

test('снимок: Москва, 1990', () => {
  const natal = charts[0].natal;
  const got = ['q02', 'q16', 'q22'].map(id => { const a = answer(Q(id), natal, LIB)!; return [id, a.keys.join('+'), a.bracket]; });
  assert.deepEqual(got, SNAPSHOT);
});
const SNAPSHOT = [
  ['q02', '0+9', 'Венера в Овне, 8-й дом; Луна в Козероге, 4-й дом'],
  ['q16', '2+9', 'Вершина в Близнецах; хозяин 10-го дома в 9-м доме'],
  ['q22', '5+9', 'Восход в Деве; хозяин карты в 9-м доме'],
];

test('лимит: 3 сразу, +1 в день, неиспользованные копятся', () => {
  assert.equal(questionsLeft('2026-12-23', '2026-12-23', 0), 3);
  assert.equal(questionsLeft('2026-12-23', '2026-12-23', 3), 0);
  assert.equal(questionsLeft('2026-12-23', '2026-12-24', 3), 1);
  assert.equal(questionsLeft('2026-12-23', '2026-12-30', 3), 7);
  assert.equal(questionsLeft('2026-12-31', '2027-01-01', 3), 1);
  assert.equal(questionsLeft('2026-12-23', '2026-12-20', 1), 2, 'часы назад — без прибавки');
  assert.equal(questionsLeft('2026-12-23', '2026-12-23', 5), 0, 'не меньше нуля');
});
