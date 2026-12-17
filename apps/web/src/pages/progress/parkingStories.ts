import type { MotionCue, MotionScenario, ParkingStory } from "./demoModel";
import { parkingAmount } from "@/lib/api/parking";
import { dayCount, dayLabel, distance, money, plus, rangeLabel } from "../rentals/rental-card/parkingDates";

export const december = (d: number) => "2026-12-" + String(d).padStart(2, "0");
const today = december(17);

export function order(story: ParkingStory) {
  const retro = story === "retro";
  const start = december(retro ? 15 : 17);
  const end = december(19);
  const days = distance(start, end) + 1;
  const planned = retro ? start : end;
  const next = plus(planned, days);
  const free = story === "free";
  const amount = free ? 0 : parkingAmount(days);
  const paid = story === "now" ? amount : 0;
  return { today, start, end, days, planned, next, amount, paid, free, retro };
}

const focus = (panel: string, area: string, caption: string, ms = 2650): MotionCue =>
  ({ panel, area, caption, ms });
const tap = (panel: string, area: string, target: string, caption: string, ms = 2500): MotionCue =>
  ({ panel, area, target, caption, ms });
const submit = "footer button";
const total = '[aria-live="polite"]';
const approval = tap("director", "dl, [data-approve]", "[data-approve]", "Директор проверяет расчёт и подтверждает операцию.", 3700);
const screen = (label: string, story: ParkingStory, ...steps: MotionCue[]): MotionScenario => ({ label, story, steps });

function booking(label: string, story: "later" | "now" | "retro" | "free") {
  const b = order(story);
  const price = money(b.amount);
  const dates = rangeLabel(b.start, b.end);
  const choice = 'fieldset:first-of-type';
  const date = (d: string) => '[data-date="' + d + '"]';
  const row = date(december(14)) + ", " + date(december(20));
  return screen(label, story,
    ...b.free ? [] : [
      tap("home", "[data-actions]", "[aria-expanded]", "В карточке аренды нажимаем «Поставить на паркинг».", 3400),
      tap("menu", "[data-menu]", "[data-menu] button:first-child", "Выбираем «На период»."),
      tap("dates", "[data-month]", date(b.start), b.retro
        ? "Сегодня 17-е. Начало стоянки ставим задним числом, на 15 декабря."
        : "Первое нажатие — начало стоянки, 17 декабря.", 3000),
      tap("range", row, date(b.end), "Второе нажатие — 19 декабря. Этот день тоже входит в паркинг.", 2950),
    ],
    ...b.free ? [
      tap("order", "section, [role=switch]", "[role=switch]:first-child span", "Для бесплатной стоянки включаем верхний переключатель.", 3100),
      tap("free", total + ", footer", submit, "Все три дня бесплатны. Дата возврата сдвигается на 22 декабря.", 3250),
    ] : [
      focus("order", "header, section", "Первый день бесплатно. Остальные " + dayCount(b.days - 1) + " по " + money(parkingAmount(2)) + ".", 2700),
      focus("order", total, (b.retro ? "Срок уже истёк. " : "") + "Возврат сдвинется с " + Number(b.planned.slice(-2)) + " на " + dayLabel(b.next) + ". Всего " + price + ".", 3000),
      ...(b.paid ? [
        tap("order", choice, choice + " button:last-child", "Клиент платит сразу. Выбираем «Сейчас»."),
        tap("now", "fieldset:last-of-type, footer", submit, "Для наличных оставляем выбранный способ и принимаем " + price + ".", 3050),
      ] : [
        focus("order", choice, "Оплату примем при встрече. «Позже» уже выбрано.", 2300),
        tap("order", choice + ", footer", submit, "Отправляем на согласование без приёма денег.", 2550),
      ]),
    ],
    approval,
    focus("result", "[data-result]", b.free ? dates + " · бесплатно. Долга за паркинг нет."
      : b.paid ? price + " уже внесены. Повторно платить не нужно."
      : (b.retro ? "Просрочки больше нет. " : "") + "В карточке аренды осталось принять " + price + " за паркинг.", 3600),
  );
}
const change = tap("session", "[data-parking-start]", "[data-change]", "В карточке аренды выбираем «Сделать паркинг бесплатным».", 3000);
const atReturn = screen("Сдаёт скутер", "finish",
  tap("return", "section", "section button:first-child", "При сдаче скутера завершаем активный паркинг.", 3000),
  focus("finish", "fieldset", "Последний день стоянки — 13 декабря включительно."),
  tap("finish", total + ", footer", submit, "Два дня стоят 250 ₽. Из внесённой тысячи на депозит вернётся 750 ₽.", 3500),
  approval,
  focus("result", "[data-result]", "Паркинг завершён. Можно продолжить приёмку скутера.", 3200));

export const parkingStories = {
  payment: [booking("Оплата позже", "later"), booking("Оплата сразу", "now"), booking("Задним числом", "retro")],
  waiver: [
    booking("Новая стоянка", "free"),
    screen("Часть оплачена", "partial", change,
      focus("balance", "fieldset", "По умолчанию спишутся только 300 ₽ долга. Внесённые 200 ₽ останутся оплатой."),
      tap("balance", "fieldset", "fieldset label:last-child", "Чтобы вернуть и внесённые деньги, выбираем второй вариант.", 3050),
      tap("full", total + ", footer", submit, "Сверяем списание долга и возврат 200 ₽ на депозит.", 3100),
      approval, focus("result", "[data-result]", "Долг снят. На депозит клиента вернулось 200 ₽.", 3000)),
    screen("Всё оплачено", "paid", change,
      tap("full", total + ", footer", submit, "За пять дней внесено 1 000 ₽. Вернём всю сумму на депозит.", 3200),
      approval, focus("result", "[data-result]", "Паркинг бесплатный. Срок аренды остался прежним.", 3000)),
  ],
  finish: [screen("Снова ездит", "resume",
    tap("session", "[data-parking-start]", "[data-change]", "Клиент снова ездит. Возобновляем аренду.", 3000),
    tap("resume", "fieldset", "fieldset label:nth-child(4)", "Выбираем первый день поездок, 13 декабря.", 2750),
    tap("shorter", total + ", footer", submit, "Стоянка сократилась с семи дней до трёх. На депозит вернётся 1 000 ₽.", 3400),
    approval, focus("result", "[data-result]", "Возврат на четыре дня раньше. Паркинг завершён.", 3200)), atReturn],
  atReturn,
  log: [
    screen("Согласование", "approval",
      tap("journal", "[data-tabs]", "[data-logtab]", "В журнале аренды №0064 открываем «Согласования».", 3100),
      tap("entries", "[data-rows]", "[data-event]", "Выбираем подтверждение директора в 22:08."),
      focus("info", "[data-trail]", "Видно, кто отправил запрос и кто подтвердил завершение паркинга.", 3500)),
    screen("Расчёт в журнале", "log",
      tap("journal", "[data-tabs]", "[data-logtab]", "В журнале аренды выбираем «Паркинг».", 2950),
      tap("entries", "[data-rows]", "[data-event]", "Открываем запись о досрочном завершении."),
      focus("info", "dl", "Вместо пяти дней осталось два. Разница в 750 ₽ зачислена на депозит.", 3600)),
  ],
};
