// HW1, V2: нагрузка на путь с динамической ценой (мероприятие 3).
//
// MODE=nfr (по умолчанию) — проектная нагрузка из спецификации, 100 итераций/с: 60 hold + 20 чтений + 10 покупок
//   (покупка = hold → order → pay, поэтому hold'ов всего 70/с, то есть 70 %). 10 % hold'ов сразу отменяются:
//   без отмен не проверить переиспользование освободившихся порядковых номеров.
// MODE=hot — поиск предела: один сектор предзаполнен PREFILL hold'ами, HOT_VUS пользователей в замкнутом цикле
//   делают hold → release. Заполненность сектора постоянна, поэтому прогоны «до» и «после» сравнимы.
//
// Запуск: k6 run -e EVENT_ID=10000000-0000-4000-8000-000000000003 -e EVENT_NO=3 -e SEATS_PER_EVENT=20000 k6/v2.js
import http from 'k6/http';
import exec from 'k6/execution';
import { check } from 'k6';
import { Counter, Rate } from 'k6/metrics';
import {
  BASE_URL, EVENT_ID, SEAT_MIN, uuid, randomSeat, join, hold, createOrder, pay, seatmap, sectorID, randomSector,
} from './lib.js';

const MODE = __ENV.MODE || 'nfr';
const DURATION = __ENV.DURATION || '3m';
const HOT_VUS = parseInt(__ENV.HOT_VUS || '200', 10);
const PREFILL = parseInt(__ENV.PREFILL || '500', 10);
const json = { 'Content-Type': 'application/json' };

const errors5xx = new Rate('errors_5xx');
const holdsOK = new Counter('holds_created');

const rate = (r, execName) => ({
  executor: 'constant-arrival-rate', rate: r, timeUnit: '1s', duration: DURATION,
  preAllocatedVUs: 50, maxVUs: 500, exec: execName,
});

const names = ['hold', 'release', 'price', 'seatmap', 'order', 'pay'];
const thresholds = {
  errors_5xx: ['rate<0.001'],
  'http_req_duration{name:hold}': ['p(95)<300', 'p(99)<700'],
  'http_req_duration{name:price}': ['p(95)<100'],
};
// пустой порог нужен, чтобы k6 вывел подметрику по имени запроса в summary
for (const n of names) thresholds[`http_req_duration{name:${n}}`] = thresholds[`http_req_duration{name:${n}}`] || ['max>=0'];

export const options = {
  scenarios: MODE === 'hot'
    ? { hot: { executor: 'constant-vus', vus: HOT_VUS, duration: DURATION, exec: 'hot' } }
    : { holds: rate(60, 'holds'), reads: rate(20, 'reads'), buys: rate(10, 'buys') },
  thresholds,
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'],
  setupTimeout: '2m',
};

function track(res) {
  errors5xx.add(res.status >= 500 || res.status === 0);
  return res;
}

function tryHold(seatId) {
  const userId = uuid();
  const token = join(userId);
  if (!token) return null;
  const res = track(hold(userId, token, seatId));
  check(res, { 'hold 201/409': (r) => r.status === 201 || r.status === 409 });
  if (res.status !== 201) return null;
  holdsOK.add(1);
  return { userId, id: res.json('id') };
}

function release(h) {
  track(http.del(`${BASE_URL}/v1/holds/${h.id}`, null, { tags: { name: 'release' } }));
}

export function setup() {
  if (MODE !== 'hot') return;
  for (let i = 0; i < PREFILL; i++) tryHold(SEAT_MIN + i); // первые PREFILL мест сектора 1
}

export function holds() {
  const h = tryHold(randomSeat());
  if (h && exec.scenario.iterationInTest % 10 === 0) release(h);
}

export function reads() {
  if (Math.random() < 0.5) {
    track(http.get(`${BASE_URL}/v1/events/${EVENT_ID}/sectors/${randomSector()}/price`, { tags: { name: 'price' } }));
  } else {
    track(seatmap(true));
  }
}

export function buys() {
  const h = tryHold(randomSeat());
  if (!h) return;
  const o = track(createOrder(h.userId, [h.id]));
  if (o.status !== 201) return;
  const p = track(pay(o.json('id'), uuid()));
  check(p, { 'pay 200': (r) => r.status === 200 });
}

export function hot() {
  // свободная половина сектора 1
  const h = tryHold(SEAT_MIN + PREFILL + Math.floor(Math.random() * (1000 - PREFILL)));
  if (h) release(h);
}

export { sectorID };
