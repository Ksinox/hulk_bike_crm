import {ViewedFilter} from "./ViewedFilter";
import {useProgressSeen,type ViewFilter} from "./useProgressSeen";
import { useId, useState } from "react";
import {
  ArrowRight, BadgeCheck, CalendarClock, CalendarDays, ChevronDown, ChevronLeft, ChevronRight,
  CircleParking, Clock3, FileSearch, HandCoins, History, Layers, ListChecks, ReceiptText,
  ShieldCheck, Undo2, Wallet, type LucideIcon,
} from "lucide-react";
import { cn, formatRub as rub } from "@/lib/utils";

type Metric = [label: string, value: string | number];
type Result = [first: Metric, second: Metric, total: Metric];
type Example = {
  title: string;
  icon: LucideIcon;
  context: string;
  field: string;
  input: { initial: number; max: number; unit?: string } | { choices: string[] };
  compare: (n: number) => [before: Result, after: Result, explanation: string];
};

// Учебные данные. Сравнение не запрашивает карточки и не создаёт платежей.
const examples: Example[] = [
  {
    title:"Отмена в журнале", icon:Undo2,
    context:"Менеджер принял деньги за продление. Затем платёж отменили. Сравните, что увидит директор.",
    field:"Принято переводом", input:{initial:1800,max:100000},
    compare:n=>[
      [["Принято",n],["Отмена","Без связи"],["Кто принял","Не видно"]],
      [["Принято",n],["Отмена","−"+rub(n)],["Кто принял","Менеджер"]],
      "Оборот после отмены — 0 ₽. В журнале остаются обе записи с номером платежа, суммой и именами сотрудников.",
    ],
  },
  {
    title:"Период продления",icon:CalendarDays,
    context:"Аренда с 7 августа оплачена до 15 декабря. Продлеваем её с 16 декабря по 600 ₽ в сутки.",
    field:"Дней продления",input:{initial:3,max:15,unit:"дн."},
    compare:n=>[
      [["Период","07.08 – "+(15+n)+".12"],["Зачислено",600*n],["Срок","Вся аренда"]],
      [["Период","16.12 – "+(15+n)+".12"],["Зачислено",600*n],["Срок",n+" дн."]],
      "В деталях видны оплаченные даты и тариф. Оборот тот же, меняется только расшифровка платежа.",
    ],
  },
  {
    title: "Часть суток", icon: Clock3,
    context: "Просрочка за день — 600 ₽ аренды и 300 ₽ штрафа.",
    field: "Клиент вносит", input: { initial: 200, max: 600 },
    compare: n => [
      [["Зачтено в аренду", n === 600 ? n : 0], ["Штраф", 300], ["Остаток долга", n === 600 ? 300 : 900]],
      [["Зачтено в аренду", n], ["Штраф", 300], ["Остаток долга", 900 - n]],
      n === 600 ? "Сутки оплачены целиком. Остался только штраф." :
        "Теперь можно оплатить часть суток. До полной оплаты дня не хватает " + rub(600 - n) + ". На депозит ничего не уходит.",
    ],
  },
  {
    title: "Часть паркинга", icon: CircleParking,
    context: "Паркинг стоит 1 000 ₽. Клиент хочет внести часть сейчас.",
    field: "Сумма за паркинг", input: { initial: 300, max: 1000 },
    compare: n => [
      [["Стоимость", 1000], ["Принято", n === 1000 ? n : 0], ["Остаток", n === 1000 ? 0 : 1000]],
      [["Стоимость", 1000], ["Принято", n], ["Остаток", 1000 - n]],
      n === 1000 ? "Паркинг оплачен полностью." : "Раньше форма требовала всю сумму. Следующий платёж начнётся с остатка " + rub(1000 - n) + ".",
    ],
  },
  {
    title: "Паркинг и продление", icon: Layers,
    context: "Из 1 000 ₽ за паркинг уже внесли 200 ₽. Продление на 3 дня стоит 1 800 ₽.",
    field: "Срок аренды", input: { choices: ["Изменился", "Без изменений"] },
    compare: unchanged => unchanged ? [
      [["Паркинг", 800], ["Продление", 1800], ["Две операции", 2600]],
      [["Паркинг", 800], ["Продление", 1800], ["Одна операция", 2600]],
      "Обе части проводятся вместе. Нажмите «Изменился», чтобы проверить, что произойдёт при ошибке.",
    ] : [
      [["Паркинг", 800], ["Продление", "Отказ"], ["Принято", 800]],
      [["Паркинг", 0], ["Продление", "Отказ"], ["Принято", 0]],
      "Пока окно было открыто, срок изменился. Теперь нужно обновить расчёт. Паркинг и продление остались без изменений.",
    ],
  },
  {
    title: "Оплата задним числом", icon: CalendarClock,
    context: "Аренда до 15 декабря. В этот день поступило 1 800 ₽ за 3 дня. Менеджер вносит платёж позже.",
    field: "Дата ввода", input: { choices: ["20 дек.", "19 дек.", "18 дек."] },
    compare: i => [
      [["Запись в истории", (20 - i) + " дек."], ["Платёж", 1800], ["Период", "Не виден"]],
      [["Поступление", "15 дек."], ["Оплачено", "16–18 дек."], ["Долг на " + (20 - i) + " дек.", (2 - i) * 900]],
      i === 2 ? "До 18 декабря включительно аренда оплачена. Первый день просрочки возможен 19 декабря." :
        "Просрочка только с 19 декабря. Аренда " + (2 - i) + " × 600 ₽ и штраф " + (2 - i) + " × 300 ₽. Дата ввода не заменяет дату поступления.",
    ],
  },
  {
    title: "Проверка продления", icon: FileSearch,
    context: "В старой записи есть продление по 600 ₽ в день. У платежа осталась отметка «Ожидает оплаты».",
    field: "Срок продления", input: { initial: 2, max: 30, unit: "дн." },
    compare: days => [
      [["Продление", days * 600], ["Статус", "В долге"], ["К взысканию", days * 600]],
      [["Продление", days * 600], ["Статус", "На сверку"], ["К взысканию", 0]],
      "Неподтверждённое продление не увеличивает долг или доход. Новое продление и оплата сохраняются вместе.",
    ],
  },
  {
    title: "Остаток при замене", icon: Wallet,
    context: "После замены скутера клиенту нужно вернуть 700 ₽. В примере для выдачи денег нужен ключ директора.",
    field: "Куда вернуть", input: { choices: ["Выдать клиенту", "На депозит"] },
    compare: deposit => [
      [["Выбор менеджера", "Нет"], ["Выдано", 0], ["На депозит", 700]],
      [["Выбрано", deposit ? "Депозит" : "Выдача"], ["Выдано", 0], [deposit ? "На депозит" : "Ждёт одобрения", 700]],
      deposit ? "Менеджер сам выбрал депозит. Клиент сможет использовать остаток при следующей оплате." :
        "Раньше разница автоматически попадала на депозит. Теперь менеджер запрашивает подтверждение перед выдачей клиенту.",
    ],
  },
  {
    title: "Прощение долга", icon: HandCoins,
    context: "Два дня по 600 ₽ и штрафы по 300 ₽. Менеджер выбирает, что простить.",
    field: "Простить", input: { choices: ["Один день", "Только штраф", "Всё"] },
    compare: i => {
      const amount = [900, 600, 1800][i];
      return [
        [["Выбор", ["Только 1 день", "Штраф", "Всё"][i]], ["До подтверждения", "Прощено"], ["Сумма", amount]],
        [["Дни к списанию", [600, 0, 1200][i]], ["Штраф к списанию", [300, 600, 600][i]], ["Останется", 1800 - amount]],
        "До подтверждения отображается расчёт. При прощении дня списывается и его штраф. Денег в кассу не поступает.",
      ];
    },
  },
  {
    title: "Платёж в должниках", icon: ListChecks,
    context: "Активная аренда с долгом 4 500 ₽. Ближайший взнос по графику — 1 500 ₽.",
    field: "Сумма платежа", input: { initial: 600, max: 1500 },
    compare: n => [
      [["Зачтено", 0], ["Остаток взноса", 1500], ["Долг аренды", 4500]],
      [["Зачтено", n], ["Остаток взноса", 1500 - n], ["Долг аренды", 4500 - n]],
      "Раньше оплата активной просрочки из дела отклонялась. Теперь платёж уменьшает долг и взнос одновременно, в доход попадает один раз.",
    ],
  },
  {
    title: "Откат оплаты", icon: Undo2,
    context: "После последнего платежа дело закрылось автоматически. Директор отменяет эту оплату в аренде.",
    field: "Сумма к откату", input: { initial: 3100, max: 10000 },
    compare: n => [
      [["Долг аренды", n], ["Дело", "Закрыто"], ["В должниках", 0]],
      [["Долг аренды", n], ["Дело", "Открыто"], ["В должниках", n]],
      "При отмене связанной оплаты долг возвращается в дело. Остальные закрытые дела не меняются.",
    ],
  },
  {
    title: "Закрытое дело", icon: History,
    context: "Долг 3 000 ₽ погашен. Позже клиент продлил аренду по 600 ₽ в день.",
    field: "Новый срок", input: { initial: 2, max: 30, unit: "дн." },
    compare: days => [
      [["Погашение", 3000], ["Лишняя запись", days * 600], ["История дела", 3000 + days * 600]],
      [["Погашение", 3000], ["Отдельно за срок", days * 600], ["История дела", 3000]],
      "Продление учитывается в аренде. Оно больше не увеличивает сумму погашений в закрытом деле.",
    ],
  },
  {
    title: "Ущерб в хронологии", icon: ReceiptText,
    context: "Акт ущерба на 12 500 ₽. Менеджер принял часть суммы через форму оплаты по акту.",
    field: "Внесено по акту", input: { initial: 4000, max: 12500 },
    compare: n => [
      [["Получено", n], ["Остаток", 12500 - n], ["В хронологии", "Нет записи"]],
      [["Получено", n], ["Остаток", 12500 - n], ["В хронологии", n]],
      "По подтверждённому платежу восстановлено событие. Повторного прихода в кассу нет.",
    ],
  },
  {
    title: "Правка акта ущерба", icon: ShieldCheck,
    context: "Акт на 12 500 ₽, внесено 4 000 ₽. Пробуем снизить сумму акта ниже уже внесённой.",
    field: "Новая сумма акта", input: { initial: 2500, max: 3999 },
    compare: n => [
      [["Акт", n], ["Без назначения", 4000 - n], ["Остаток долга", 0]],
      [["Акт сохранён", 12500], ["Внесено", 4000], ["Остаток долга", 8500]],
      "Правка остановлена. Сначала нужно согласовать возврат или зачёт разницы " + rub(4000 - n) + ". Первоначальный платёж сохранён.",
    ],
  },
  {
    title: "Ущерб по договорённости", icon: HandCoins,
    context: "Ущерб по акту 12 500 ₽. Деньги ещё не принимали. Директор подтвердил снижение суммы.",
    field: "Согласовано с клиентом", input: { initial: 2500, max: 12499 },
    compare: n => [
      [["Частичный платёж", n], ["Снижение", 0], ["Остаток", 12500 - n]],
      [["Платёж", n], ["Снижение", 12500 - n], ["Остаток", 0]],
      "Сначала фиксируем причину и новый итог, затем принимаем "+rub(n)+". Скидка не входит в выручку. При обычной частичной оплате остаток остаётся долгом.",
    ],
  },
  {
    title: "Похожее продление", icon: History,
    context: "Неделя за 3 500 ₽ уже проведена. Снова выбираем тот же день оплаты и ещё неделю.",
    field: "Второй платёж", input: { choices: ["Ошибка ввода", "Отдельный перевод"] },
    compare: confirmed => [
      [["Продлений", "2"], ["Дней", "14"], ["Принято", 7000]],
      [["Продлений", confirmed?"2":"1"], ["Дней", confirmed?"14":"7"], ["Принято", confirmed?7000:3500]],
      "Форма показывает номер прежнего платежа. Второй срок можно добавить после сверки, если это отдельная оплата.",
    ],
  },
  {
    title: "Пересчёт штрафа в журнале", icon: CalendarClock,
    context: "До 15 декабря всё оплачено. 19 декабря вводим платёж, полученный 15-го. Сутки стоят 600 ₽, штраф 300 ₽.",
    field: "Оплаченный срок", input: { choices: ["3 дня", "1 день", "2 дня", "4 дня"] },
    compare: i => {
      const days = [3,1,2,4][i]!;
      return [
        [["За аренду", days*600], ["Оплата штрафа", 0], ["Пересчёт", "Не виден"]],
        [["За аренду", days*600], ["Оплата штрафа", 0], ["Штраф уменьшился", days*300]],
        "До ввода штраф составлял 1 200 ₽. После пересчёта за " + (4-days) + " дн. осталось " + (4-days)*300 + " ₽ штрафа. В журнале видны обе даты и сотрудник.",
      ];
    },
  },
  {
    title: "Кто может откатить", icon: ShieldCheck,
    context: "Уведомление исчезло. Кто может отменить платёж из хронологии?",
    field: "Сотрудник", input: { choices: ["Администратор", "Директор"] },
    compare: i => [
      [["Отмена", "Доступна"], ["Платёж", "Отменён"], ["Долг", 1800]],
      [["Отмена", i ? "Доступна" : "Закрыта"], ["Платёж", i ? "Отменён" : "Сохранён"], ["Долг", i ? 1800 : 0]],
      "Из хронологии отменяет только директор. Администратор может отменить свою последнюю операцию в течение 10 секунд. Обе записи останутся в журнале.",
    ],
  },
  {
    title: "Сокращение срока", icon: CalendarDays,
    context: "Клиент оплатил 7 дней по 600 ₽. При сокращении срока разницу решили вернуть на депозит.",
    field: "Оставить дней", input: { initial: 5, max: 6, unit: "дн." },
    compare: n => [
      [["Новый срок", n + " дн."], ["Стоимость", n * 600], ["Старый платёж", n * 600]],
      [["На депозит", (7 - n) * 600], ["Стоимость", n * 600], ["Старый платёж", 4200]],
      "Первоначальный платёж сохраняется. Возврат разницы " + rub((7 - n) * 600) + " отражается отдельной операцией.",
    ],
  },
];

function Ledger({ fixed, rows, other }: { fixed?: boolean; rows: Result; other:Result }) {
  const Mark = fixed ? BadgeCheck : History;
  return (
    <div className={cn("pc-side min-w-0 rounded-2xl border px-3 py-3 sm:p-4",
      fixed ? "border-green-600/25 bg-green-soft/50" : "border-border bg-surface-soft")}>
      <div className={cn("mb-3 flex items-center gap-1.5 font-bold", fixed ? "text-green-ink" : "text-muted")}>
        <Mark aria-hidden size={17} />{fixed ? "Исправлено" : "Было"}
      </div>
      <dl>
        {rows.map(([name, value], i) => (
          <div className={cn("pc-line", i === 2 && "mt-2 border-t border-current/10 pt-2")} key={i}>
            <dt className="text-muted">{name}</dt>
            <dd className={cn("font-bold tabular-nums", i === 2 && "pc-total font-display", fixed && i === 2 && "text-green-ink")}>
              {typeof value === "number" ? rub(value) : value}
            </dd>
            {typeof value==="number" && typeof other[i]?.[1]==="number" && (value!==0 || other[i]?.[1]!==0) &&
              <div aria-hidden className="pc-meter"><i style={{width:(100*Math.abs(value)/Math.max(1,Math.abs(value),Math.abs(Number(other[i]?.[1]))))+"%",background:fixed?"#07986a":"#99a9c5"}}/></div>}
          </div>
        ))}
      </dl>
    </div>
  );
}

function ComparisonExample({ example, viewed }: { example: Example;viewed:()=>void }) {
  const { field, input, compare } = example;
  const [draft, setDraft] = useState("initial" in input ? String(input.initial) : "0");
  const [run, setRun] = useState(0);
  const hint = useId();
  const invalid = "initial" in input && (!Number(draft) || Number(draft) > input.max);
  const [before, after, why] = compare(invalid ? input.initial : Number(draft));
  const unit = "max" in input ? input.unit ?? "₽" : "";
  return (
    <div className="min-w-0 self-center">
      <h4 className="pc-desktop font-display text-xl font-extrabold">{example.title}</h4>
      <p className="pc-context mt-1 text-[14px] text-ink-2">{example.context}</p>
      {"choices" in input ? (
        <fieldset className="mt-4">
          <legend className="mb-1.5 text-[12px] font-semibold text-muted">{field}</legend>
          <div className="flex items-stretch gap-1 rounded-xl bg-surface-soft p-1">
            {input.choices.map((choice, idx) => <button key={choice} type="button" aria-pressed={Number(draft) === idx}
              onClick={() => {setDraft(String(idx));setRun(r=>r+1);viewed();}}
              className={cn("min-h-10 flex-1 rounded-[10px] px-1 text-[13px] font-bold transition-colors",
                Number(draft) === idx ? "bg-blue-600 text-white" : "text-muted hover:text-ink")}>
              {choice}
            </button>)}
          </div>
        </fieldset>
      ) : (
        <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={e=>{ e.preventDefault(); if (!invalid){setRun(r=>r+1);viewed()} }}>
          <label className="min-w-0 flex-1">
            <span className="mb-1.5 block text-[12px] font-semibold text-muted">{field}</span>
            <span className={cn("flex h-11 items-center gap-2 rounded-xl border px-3 font-bold focus-within:ring-2 focus-within:ring-blue-500",
              invalid ? "border-red-500" : "border-border-strong")}>
              <input inputMode="numeric" autoComplete="off" maxLength={6} value={draft} aria-invalid={invalid}
                aria-describedby={invalid ? hint : undefined} onFocus={e => e.currentTarget.select()}
                onChange={e => setDraft(e.target.value.replace(/\D/g,""))}
                className="h-full min-w-0 flex-1 bg-transparent text-right text-[17px] tabular-nums outline-none" />
              <span className="text-muted">{unit}</span>
            </span>
          </label>
          <button type="submit" disabled={invalid}
            className="flex min-h-11 items-center gap-2 rounded-xl bg-blue-600 px-4 font-bold text-white transition-colors hover:bg-blue-700 disabled:opacity-50">
            Сравнить <ArrowRight size={16} aria-hidden />
          </button>
        </form>
      )}
      <div aria-live="polite" aria-atomic="true">
        {invalid ? <p id={hint} className="mt-4 min-h-48 text-red-ink">
          Введите целое число от 1 до {input.max.toLocaleString("ru-RU")} {unit}
        </p> : (
          <div key={run + "-" + draft} className="pc-comparison mt-4">
            <div className="grid grid-cols-2 gap-2 sm:gap-3">
              <Ledger rows={before} other={after} />
              <Ledger fixed rows={after} other={before} />
            </div>
            <p className="pc-why mt-4 flex items-start gap-2 text-[13px] leading-relaxed text-ink-2">
              <BadgeCheck aria-hidden className="mt-0.5 shrink-0 text-green-ink" size={18} />
              {why}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export function PaymentComparison() {
  const [selected, setSelected] = useState(2);
  const {isFresh,markMany,markSeen}=useProgressSeen();
  const [filter,setFilter]=useState<ViewFilter>("all");
  const key=(e:Example)=>"fix:"+e.title;
  const fresh=examples.filter(e=>isFresh(key(e))).length;
  const visible=examples.map((e,i)=>({e,i})).filter(({e,i})=>filter==="all"||
    (filter==="new"?(isFresh(key(e))||i===selected):!isFresh(key(e))));
  const example=examples[selected];
  function choose(i:number){setSelected(i);markSeen(key(examples[i]!))}
  function switchList(f:ViewFilter){
    setFilter(f);
    setSelected(examples.findIndex(e=>f==="all"||isFresh(key(e))===(f==="new")));
  }
  const move=(delta:number)=>{
    const at=visible.findIndex(x=>x.i===selected);
    const next=visible[(at+delta+visible.length)%visible.length];
    if(next)choose(next.i);
  };
  return (
    <section className="pc mt-3 rounded-[22px] border border-border bg-surface text-[14px] text-ink shadow-card-sm"
      aria-label="Сравнить расчёты по аренде">
      <style>{styles}</style>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-4 sm:px-6">
        <h3 className="flex items-center gap-2 font-display text-lg font-extrabold">
          <ReceiptText aria-hidden className="text-blue-600" size={21} /> Исправленные баги
        </h3>
        <span className="text-[12px] font-semibold text-muted">{examples.length} сценариев · учебный режим</span>
      </header>
      <div className="px-3 pt-2 sm:px-6 sm:max-w-lg">
        <ViewedFilter value={filter} change={switchList} fresh={fresh} total={examples.length}
          all={()=>{markMany(examples.map(e=>({id:key(e)})));setFilter("seen");setSelected(Math.max(selected,0))}}/>
      </div>
      {!example?<div className="p-6 text-muted">{filter==="new"?"Все исправления просмотрены":"Вы ещё не смотрели исправления"}</div>:
      <div className="pc-layout">
        <nav className="pc-desktop space-y-0.5 overflow-y-auto overscroll-contain border-r border-border p-3" aria-label="Финансовые ситуации">
          {visible.map(({e:{title,icon:Icon},i}) => (
            <button type="button" key={title} aria-current={i===selected || undefined}
              onClick={()=>choose(i)} className={cn("flex min-h-9 w-full items-center gap-2.5 rounded-xl px-3 py-1.5 text-left text-[13px] font-semibold",
                selected===i ? "bg-blue-50 text-blue-700" : "text-ink-2 hover:bg-surface-soft")}>
              <Icon size={16} aria-hidden className="shrink-0" />
              {title}{isFresh("fix:"+title)&&<i aria-label="Новое" className="ml-auto size-2 shrink-0 rounded-full bg-blue-600"/>}
            </button>
          ))}
        </nav>
        <div className="pc-main min-w-0">
          <div className="pc-mobile mb-3 items-center gap-1.5">
            <button type="button" aria-label="Предыдущий пример" onClick={()=>move(-1)}><ChevronLeft size={18}/></button>
            <label className="relative min-w-0 flex-1">
              <select aria-label="Выберите пример" value={selected} onChange={e=>choose(Number(e.target.value))}
                className="h-11 w-full appearance-none truncate rounded-xl bg-blue-50 pl-2.5 pr-7 text-[13px] font-bold text-blue-700">
                {visible.map(({e:ex,i})=><option key={ex.title} value={i}>{ex.title}{isFresh(key(ex))?" · новое":""}</option>)}
              </select>
              <ChevronDown size={16} aria-hidden className="pointer-events-none absolute right-2 top-3.5 text-blue-600"/>
            </label>
            <button type="button" aria-label="Следующий пример" onClick={()=>move(1)}><ChevronRight size={18}/></button>
          </div>
          <ComparisonExample key={selected} example={example} viewed={()=>markSeen(key(example))}/>
        </div>
      </div>}
    </section>
  );
}

const styles = `
.pc { container: payments / inline-size; }
.pc-layout { display: grid; grid-template-columns: 262px minmax(0, 1fr); }
.pc-layout nav { scrollbar-width:thin; }
.pc-main { padding: clamp(18px, 3cqw, 38px); width:100%; max-width: 1040px; margin:auto; }
.pc-mobile { display: none; }
.pc-mobile button { display:grid; place-items:center; width:42px; height:44px; border-radius:12px; background:hsl(var(--surface-soft)); }
.pc :is(button,select):focus-visible { outline:2px solid hsl(var(--blue-600)); outline-offset:-2px; }
.pc-line { display:flex; align-items:center; justify-content:space-between; gap:6px; min-height:32px; font-size:13px; }
.pc-line dd { text-align:right; }
.pc-total { font-size:clamp(16px,1.55cqw,21px); }
@container payments (max-width: 879px) {
  .pc-layout { display:block; }
  .pc-desktop { display:none; }
  .pc-mobile { display:flex; }
}
@container payments (max-width: 620px) {
  .pc-main { padding:14px; }
  .pc-line { display:block; min-height:50px; font-size:14px; }
  .pc-line dt { font-size:12px; }
  .pc-line dd { text-align:left; }
  .pc-total { font-size:18px; }
  .pc-line dd, .pc-line dt { overflow-wrap:anywhere; }
  .pc-comparison { font-size:13px; }
}
@container payments (max-width: 360px) {
  .pc-main { padding:10px; }
  .pc-mobile button { width:36px; }
  .pc-comparison dl { line-height:1.35; }
  .pc-comparison .pc-line { min-height:54px; }
  .pc-comparison svg { display:none; }
  .pc-comparison .pc-total { font-size:16px; }
}
 .pc :is(button,input,select):focus { outline:none; }
.pc :is(button,input,select):focus-visible,[data-dev-tab]:focus-visible {outline:3px solid #82acff;outline-offset:1px}
.pc-layout nav{max-height:min(65dvh,670px)}
.pc nav button{min-height:42px;font-size:14px}
.pc .pc-line{display:grid;grid-template-columns:1fr;gap:4px;padding-block:9px;min-height:80px;align-content:start}
.pc .pc-line dt{font-size:14px;line-height:1.32}
.pc .pc-line dd{font-size:clamp(16px,2.1cqw,20px);line-height:1.2;text-align:left;overflow-wrap:anywhere}
.pc .pc-line .pc-total{font-size:clamp(18px,2.45cqw,25px)}
.pc-meter{margin-top:4px;border-radius:8px;background:#d7e0ed99;height:6px;overflow:hidden}
.pc-meter i{display:block;height:100%;border-radius:8px;transform-origin:left}
.pc .pc-why{font-size:14px;line-height:1.45;background:#eff5ff;color:#203e6b;border-radius:15px;padding:13px}
.pc-side dl{display:grid;grid-template-rows:1fr 1fr auto}
.pc-side .pc-line:last-child{margin-top:0}
.pc .pc-main:has(.pc-mobile select) select{font-size:15px}
@container payments (max-width:620px){
.pc .pc-line dt{font-size:13px}
.pc .pc-line{min-height:73px;padding-block:6px}
.pc-side{padding:10px}
.pc-side>div:first-child{margin-bottom:5px}
.pc-comparison>.grid{grid-template-rows:auto;align-items:stretch}
.pc .pc-side dl{grid-template-rows:repeat(3,minmax(78px,auto))}
}
@media (prefers-reduced-motion:no-preference) {
  @keyframes pc-fill{from{transform:scaleX(0)}}
  .pc-meter i{animation:pc-fill .46s .14s ease-out both}
  @keyframes pc-in {from { opacity:0; transform:translateY(7px); } to { opacity:1; transform:none; }}
  @keyframes pc-balance {from { opacity:0; transform:scale(.91); } to { opacity:1; transform:none; }}
  .pc-line { animation:pc-in .3s ease-out both; }
  .pc-line:nth-child(2) { animation-delay:.1s; }
  .pc-line:nth-child(3) { animation:pc-balance .35s .21s cubic-bezier(.15,.83,.3,1.2) both; }
  .pc-why { animation:pc-in .32s .32s ease-out both; }
}
`;
