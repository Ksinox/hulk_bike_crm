/** Реальные состояния CRM на тестовых данных. Загружаем только выбранный показ. */
export const frames = {
  clientPay: "progress/demos/clientPay.webp",
  negotiated: "progress/demos/negotiated.webp",
  rental: "progress/demos/rental.webp",
  period: "progress/demos/period.webp",
  retro: "progress/demos/retro.webp",
  retroChoice: "progress/demos/retroChoice.webp",
  retroTotal: "progress/demos/retroTotal.webp",
  dates: "progress/demos/dates.webp",
  first: "progress/demos/first.webp",
  later: "progress/demos/later.webp",
  now: "progress/demos/now.webp",
  free: "progress/demos/free.webp",
  resume: "progress/demos/resume.webp",
  confirm: "progress/demos/confirm.webp",
  paid: "progress/demos/paid.webp",
  partial: "progress/demos/partial.webp",
  back: "progress/demos/back.webp",
  active: "progress/demos/active.webp",
  finish: "progress/demos/finish.webp",
  returned: "progress/demos/returned.webp",
  inspect: "progress/demos/inspect.webp",
  summary: "progress/demos/summary.webp",
  credit: "progress/demos/credit.webp",
  waive: "progress/demos/waive.webp",
  log: "progress/demos/log.webp",
  approval: "progress/demos/approval.webp",
  fleet: "progress/demos/fleet.webp",
  missing: "progress/demos/missing.webp",
  km: "release/2.1.1/km.png",
  profile: "progress/dec-2026/visibility390.png",
  contacts: "progress/dec-2026/contacts-detail-390.png",
  application: "progress/demos/application.webp",
  sent: "progress/demos/sent.webp",
  contract: "progress/dec-2026/eq-system-contract_full-60.png",
  empty: "progress/dec-2026/eq-system-contract_full-63.png",
  act: "progress/dec-2026/eq-system-act_return-60.png",
  noact: "progress/dec-2026/eq-system-act_return-63.png",
  draft: "progress/dec-2026/draft-390.png",
  continue: "progress/dec-2026/resumed-390.png",
  warehouse: "progress/demos/warehouse.webp",
  create: "progress/demos/create.webp",
  fill: "progress/demos/fill.webp",
  revision: "progress/demos/revision.webp",
  swap: "progress/dec-2026/swapdec.png",
  replacement: "progress/dec-2026/swapdec2.png",
  debt: "progress/demos/debt.webp",
  parts: "progress/demos/parts.webp",
  debtCase: "progress/demos/debtCase.webp",
  write: "progress/demos/write.webp",
  claim: "progress/demos/claim.webp",
  receipt: "progress/demos/receipt.webp",
  policy: "progress/dec-2026/policy390.png",
  choice: "progress/dec-2026/sales-choice.png",
  hand: "progress/demos/hand.webp",
  buyer: "progress/demos/buyer.webp",
  passport: "progress/demos/passport.webp",
  person: "progress/demos/person.webp",
  paper: "progress/dec-2026/sales-paper-pc.png",
  stock: "progress/demos/stock.webp",
  rented: "progress/dec-2026/sales-rent-pc.png",
  sales: "progress/demos/sales.webp",
  urgent: "progress/demos/urgent.webp",
  quick: "progress/demos/quick.webp",
  invest: "progress/demos/invest.webp",
  sell: "progress/demos/sell.webp",
  split: "progress/demos/split.webp",
  sold: "progress/demos/sold.webp",
  man: "progress/dec-2026/manager390.png",
  rates: "progress/dec-2026/tier-intro.png",
  terms: "progress/dec-2026/buyout-plan-pc.png",
  custom: "progress/dec-2026/buyout-manual-pc.png",
  below: "progress/dec-2026/buyout-before-pc.png",
  point: "progress/dec-2026/buyout-point-pc.png",
  above: "progress/dec-2026/buyout-above-pc.png",
  payroll: "progress/demos/payroll.webp",
  bonus: "progress/demos/bonus.webp",
  accepted: "progress/demos/accepted.webp",
  wages: "progress/demos/wages.webp",
  expenses: "progress/demos/expenses.webp",
  cats: "progress/demos/cats.webp",
  income: "progress/demos/income.webp",
  details: "progress/demos/details.webp",
  budget: "progress/demos/budget.webp",
  limit: "progress/demos/limit.webp",
  overview: "progress/demos/overview.webp",
  add: "progress/demos/add.webp",
  item: "progress/demos/item.webp",
  full: "progress/demos/full.webp",
  discount: "progress/demos/discount.webp",
  online: "progress/demos/online.webp",
  total: "progress/demos/total.webp",
  amount: "progress/demos/amount.webp",
  basket: "progress/demos/basket.webp",
  exp: "progress/demos/exp.webp",
  oil: "progress/demos/oil.webp",
  edit: "progress/demos/edit.webp",
  pay: "progress/dec-2026/sales-payment-pc.png",
  deal: "progress/demos/deal.webp",
  profit: "progress/demos/profit.webp",
  call: "progress/demos/call.webp",
  promise: "progress/demos/promise.webp",
  tomorrow: "progress/demos/tomorrow.webp",
  reschedule: "progress/demos/reschedule.webp",
  late: "progress/demos/late.webp",
  repay: "progress/demos/repay.webp",
  after: "progress/demos/after.webp",
  history: "progress/demos/history.webp",
  options: "progress/demos/options.webp",
  close: "progress/demos/close.webp",
  approve: "progress/demos/approve.webp",
  paidOff: "progress/demos/paidOff.webp",
  search: "progress/demos/search.webp",
  events: "progress/demos/events.webp",
  share: "progress/dec-2026/journal-1440.png",
  find: "progress/demos/find.webp",
  payment: "progress/demos/payment.webp",
} as const;

export type Frame = keyof typeof frames;
// Координаты в процентах исходного кадра. Камера охватывает прямоугольник целиком.
export type Focus = readonly [centerX: number, centerY: number, width: number, height: number];
export type Typing = readonly [left: number, top: number, width: number, height: number, characters: number];
export interface Cue {
  frame: Frame;
  caption: string;
  focus: Focus;
  x: number;
  y: number;
  typing?: Typing;
  pointOnly?: boolean;
}

export type Scenario = { label: string; steps: Cue[] };
export interface Demonstration {
  requests: number[];
  area: string;
  variants: Scenario[];
}

export function cue(frame: Frame, caption: string, x: number, y: number,
  focus: Focus = [50, 50, 100, 100], typing?: Typing): Cue {
  return { frame, caption, x, y, focus, typing };
}
export function scenario(label: string, ...steps: Cue[]): Scenario {
  return { label, steps };
}
export function demo(request: number | number[], area: string, ...variants: Scenario[]): Demonstration {
  return { requests: typeof request === "number" ? [request] : request, area, variants };
}

export function camera(focus: Focus, width: number, height: number, stageWidth: number, stageHeight: number) {
  const [x, y, w, h] = focus;
  const scale = Math.min(stageWidth / (width * w / 100), stageHeight / (height * h / 100), 1.65);
  const position = (viewport: number, image: number, center: number) =>
    image <= viewport ? (viewport - image) / 2 : Math.max(viewport - image, Math.min(0, viewport / 2 - image * center / 100));
  return { scale, left: position(stageWidth, width * scale, x), top: position(stageHeight, height * scale, y) };
}

export function duration(step: Cue) {
  return Math.max(step.typing ? 4300 : 3200, Math.min(5800, step.caption.length * 62));
}

export function locate(steps: Cue[], elapsed: number) {
  let start = 0;
  for (const [index, step] of steps.entries()) {
    const ms = duration(step);
    if (elapsed < start + ms || index === steps.length - 1) {
      return { index, start, fraction: Math.min(1, Math.max(0, (elapsed - start) / ms)) };
    }
    start += ms;
  }
  throw new Error("В сценарии нет шагов");
}
