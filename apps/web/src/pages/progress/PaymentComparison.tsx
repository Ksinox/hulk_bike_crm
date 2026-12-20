import {ViewedFilter} from "./ViewedFilter";
import {useProgressSeen,type ViewFilter} from "./useProgressSeen";
import { useId, useState } from "react";
import {
  ArrowRight, BadgeCheck, CalendarClock, CalendarDays, ChevronDown, ChevronLeft, ChevronRight,
  CircleParking, Clock3, FileSearch, HandCoins, History, Layers, ListChecks, ReceiptText,
  ShieldCheck, Undo2, Wallet, type LucideIcon,
} from "lucide-react";
import { cn, formatRub as rub } from "@/lib/utils";

import type {ReactNode} from "react";
import type {ApiActivityItem} from "@/lib/api/activity";
import {RentalAudit} from "@/components/RentalAudit";
import {Row} from "../dashboard/Journal";
import {FineDetail} from "../rentals/FineDetail";
import {KpiCard} from "../rentals/rental-card/RentalKpiCard";
import {FooterRow} from "../rentals/PaymentFooterRow";
import {PaymentSummary} from "../rentals/PaymentSummary";

function chip(amount:number,label="Долг",due=true){
  return <div className="pc-chip"><KpiCard label={label} value={rub(amount)}
    accent={amount===0?"muted":due?"red":"blue"}/></div>
}
function line(label:string,value:number|string,tone?:"green"|"red"){
  return <FooterRow label={label} value={typeof value==="string"?value:rub(value)} tone={tone}/>
}
function debt(rent:number,fine:number,days=1){
  return <>{chip(rent+fine)}
    <FineDetail layout="finance" bill={{end:"2026-12-18",days,daily:600,perDay:300,charge:days*300,
      current:fine,carried:0,fine,daysCharge:rent,total:rent+fine,history:[]}}/>
  </>
}
function receipt(amount:number,name:string,label:string,details:string){
  return <div className="rf-window"><details>
    <PaymentSummary name={name} label={label} net={amount} amount={amount}/>
    <div className="rf-detail">{details}</div>
  </details></div>
}
function entry(amount:number,mode:"paid"|"undo"|"oldUndo"|"recalc",days=3,entered=19){
  const undo=mode==="undo"||mode==="oldUndo";
  const balance=(d:number)=>({days:d,rent:d*600,fine:d*300});
  const item:ApiActivityItem={
    id:undo?84:83,userId:undo?2:1,userRole:undo?"director":"admin",userName:undo?"Директор":"Менеджер",
    entity:"rental",entityId:275,createdAt:"2026-12-"+entered+(undo?"T09:52:00":"T09:48:00")+"+03:00",
    action:undo?"payment_rolled_back":"rental_extended",summary:undo?"Платёж отменён":"Аренда продлена",
    meta:mode==="oldUndo"?{}:mode==="undo"?{amount,paymentId:71,activityId:83,kind:"extend",original:{userName:"Менеджер"}}:
      mode==="recalc"?{amount,paymentId:71,paidPeriod:{endBefore:"2026-12-15",days},
        backdate:{paidOn:"2026-12-15",enteredOn:"2026-12-"+entered,rentPaid:amount,finePaid:0,
          before:balance(entered-15),after:balance(entered-15-days),recalculatedFine:days*300}}:{amount}
  };
  return <JournalExample item={item}/>
}
function JournalExample({item}:{item:ApiActivityItem}){
  const [open,toggle]=useState(false);
  return <div className="jr">
    <Row item={item} selected={open} open={()=>toggle(!open)}/>
    {open&&<div className="pc-event">Аренда №0275 · {item.userName}
      <RentalAudit item={item}/></div>}
  </div>
}
type Example = {
  title:string;icon:LucideIcon;context:string;field:string;action?:string;
  input:{initial:number;max:number;unit?:string}|{choices:string[]};
  source:(n:number)=>ReactNode;
  compare:(n:number)=>[before:ReactNode,after:ReactNode,explanation:string];
};

// Используем только отображение карточек. Учебные операции не вызывают API.
const examples:Example[]=[
  {
    title:"Отмена в журнале",icon:Undo2,context:"Менеджер принял перевод за продление. Директор отменяет операцию.",
    field:"Принято переводом",input:{initial:1800,max:100000},action:"Откатить",
    source:n=>chip(n,"Принято",false),
    compare:n=>[
      <>{entry(n,"oldUndo")}{line("Платёж","Не указан")}</>,
      <>{entry(n,"undo")}{line("Платёж №71",n)}</>,
      "Оборот после отмены — 0 ₽. Теперь у отмены видны сумма и номер исходного платежа. Нажмите на запись, чтобы посмотреть детали.",
    ],
  },
  {
    title:"Период продления",icon:CalendarDays,context:"Аренда с 7 августа оплачена до 15 декабря. Ставка 600 ₽ в сутки.",
    field:"На сколько продлить",input:{initial:3,max:15,unit:"дн."},action:"Продлить",
    source:n=>chip(n*600,"К оплате",false),
    compare:n=>[
      receipt(n*600,"Аренда","07.08 – "+(15+n)+".12","Оплата 15 декабря. Показан весь срок аренды."),
      receipt(n*600,"Продление","16.12 – "+(15+n)+".12",n+" дн. × 600 ₽ · оплата 15 декабря"),
      "В финансовой истории виден срок именно этого продления. Сумма поступления осталась прежней.",
    ],
  },
  {
    title:"Часть суток",icon:Clock3,context:"За 19 декабря — 600 ₽ аренды и 300 ₽ штрафа.",
    field:"Клиент вносит",input:{initial:200,max:599},action:"Принять оплату",
    source:()=>chip(900),
    compare:n=>[
      debt(600,300),debt(600-n,300),
      "Раньше долг не менялся. Теперь "+rub(n)+" идут в счёт аренды. Штраф остаётся прежним.",
    ],
  },
  {
    title:"Часть паркинга",icon:CircleParking,context:"За паркинг начислено 1 000 ₽. Клиент хочет внести часть сейчас.",
    field:"За паркинг",input:{initial:300,max:999},action:"Принять оплату",
    source:()=>chip(1000),
    compare:n=>[
      <>{chip(1000)}{line("Паркинг",1000)}{line("Принято",0)}</>,
      <>{chip(1000-n)}{line("Паркинг",1000)}{line("Принято",n,"green")}</>,
      "Раньше форма требовала всю сумму. Следующий платёж начнётся с остатка "+rub(1000-n)+".",
    ],
  },
  {
    title:"Паркинг и продление",icon:Layers,context:"Осталось 800 ₽ за паркинг. Ещё 1 800 ₽ за три дня продления.",
    field:"Срок аренды, пока открыто окно оплаты",input:{choices:["Изменился","Не изменился"]},
    source:()=>chip(2600,"К оплате",false),
    compare:ok=>[
      <>{chip(ok?2600:800,"Принято",false)}{line("Паркинг",800)}{line("Продление",ok?1800:"Отказ")}</>,
      <>{chip(ok?2600:0,"Принято",false)}{line("Паркинг",ok?800:0)}{line("Продление",ok?1800:0)}</>,
      ok?"Паркинг и продление проходят одним платежом.":"Раньше списывались только 800 ₽. Теперь обе части остановлены до обновления расчёта. Повторно платить за паркинг не придётся.",
    ],
  },
  {
    title:"Оплата задним числом",icon:CalendarClock,context:"15 декабря клиент внёс 1 800 ₽ за 16–18 декабря. Менеджер регистрирует платёж позже.",
    field:"Когда внесли в CRM",input:{choices:["20 дек.","19 дек.","18 дек."]},
    source:i=>chip((5-i)*900),
    compare:i=>[
      <>{entry(1800,"paid",3,20-i)}<p>Видна только дата ввода · {20-i}.12</p></>,
      <>{entry(1800,"recalc",3,20-i)}{chip((2-i)*900)}</>,
      i===2?"До 18 декабря всё оплачено. Просрочки нет.":"Оплачено по 18 декабря включительно. Долг только с 19 декабря за "+(2-i)+" дн. по 600 ₽ и по 300 ₽ штрафа.",
    ],
  },
  {
    title:"Проверка продления",icon:FileSearch,context:"У старого продления по 600 ₽ в сутки осталась отметка «Ожидает оплаты».",
    field:"Срок продления",input:{initial:2,max:30,unit:"дн."},action:"Проверить",
    source:n=>chip(n*600,"Продление",false),
    compare:n=>[
      <>{chip(n*600)}{line("Продление",n*600,"red")}</>,
      <>{chip(0)}{line("На сверку",n*600)}</>,
      "Спорное продление отправлено на сверку. До выяснения оно не увеличивает ни долг, ни доход.",
    ],
  },
  {
    title:"Остаток при замене",icon:Wallet,context:"После замены скутера клиенту причитается 700 ₽. Для выдачи нужен ключ директора.",
    field:"Куда вернуть",input:{choices:["Выдать клиенту","На депозит"]},
    source:()=>chip(700,"К возврату",false),
    compare:deposit=>[
      <>{chip(700,"Депозит",false)}{line("Выдано",0)}<p>Зачислено автоматически</p></>,
      <>{chip(deposit?700:0,"Депозит",false)}{line("Выдано",0)}<p>{deposit?"Зачислено по выбору менеджера":"Ждём одобрения выдачи 700 ₽"}</p></>,
      deposit?"Остаток можно использовать при следующей оплате.":"Деньги пока у менеджера. Выдать их клиенту можно после подтверждения директора.",
    ],
  },
  {
    title:"Прощение долга",icon:HandCoins,context:"Два дня по 600 ₽ и два штрафа по 300 ₽. Менеджер ещё не подтвердил списание.",
    field:"Что простить",input:{choices:["Один день","Штраф","Всё"]},
    source:()=>chip(1800),
    compare:i=>{
      const amount=[900,600,1800][i]!;
      return [
        <>{chip(amount,"Прощено",false)}<p>Показано до подтверждения</p></>,
        <>{chip(1800-amount,"Останется")}{line("За дни",i===1?0:i===0?600:1200)}{line("Штраф",i===0?300:600)}</>,
        "Пока долг 1 800 ₽. После подтверждения спишется "+rub(amount)+". В кассу деньги не поступят.",
      ];
    },
  },
  {
    title:"Платёж в должниках",icon:ListChecks,context:"Открыто дело по активной аренде. По графику сейчас нужно внести 1 500 ₽.",
    field:"Клиент вносит",input:{initial:600,max:1500},action:"Принять оплату",
    source:()=>chip(4500),
    compare:n=>[
      <>{chip(4500)}{line("Принято",0)}{line("До взноса",1500)}</>,
      <>{chip(4500-n)}{line("Принято",n,"green")}{line("До взноса",1500-n)}</>,
      "Раньше форма отклоняла платёж. Теперь он уменьшает и долг аренды, и остаток взноса по делу. В доход попадает один раз.",
    ],
  },
  {
    title:"Откат оплаты",icon:Undo2,context:"Последний платёж закрыл дело. Директор отменяет его в карточке аренды.",
    field:"Сумма к откату",input:{initial:3100,max:10000},action:"Откатить",
    source:()=>chip(0),
    compare:n=>[
      <>{chip(0,"По делу")}{line("Аренда",n)}<p>Дело закрыто</p></>,
      <>{chip(n,"По делу")}{line("Аренда",n,"red")}<p>Дело открыто</p></>,
      "После отмены долг снова виден в «Должниках». В карточке аренды и в деле показаны одни и те же "+rub(n)+".",
    ],
  },
  {
    title:"Закрытое дело",icon:History,context:"Дело закрыто после выплаты 3 000 ₽. Позже клиент продлил аренду по 600 ₽ в день.",
    field:"Новый срок",input:{initial:2,max:30,unit:"дн."},action:"Продлить",
    source:()=>chip(3000,"Погашено",false),
    compare:n=>[
      <>{chip(3000+600*n,"По делу",false)}{receipt(n*600,"Продление","В деле","Ошибочно попало в погашения")}</>,
      <>{chip(3000,"По делу",false)}{receipt(n*600,"Продление","В аренде","Только в истории аренды")}</>,
      "Продление больше не увеличивает сумму погашений в закрытом деле.",
    ],
  },
  {
    title:"Ущерб в хронологии",icon:ReceiptText,context:"Составили акт на 12 500 ₽. Менеджер принимает деньги через форму оплаты по акту.",
    field:"Внесено по акту",input:{initial:4000,max:12500},action:"Принять оплату",
    source:()=>chip(12500),
    compare:n=>[
      <>{line("Платежи","Нет")}{chip(12500-n)}</>,
      <>{receipt(n,"Ущерб","Акт №25","Оплата по акту · перевод")}{chip(12500-n)}</>,
      "Долг уменьшался правильно. Теперь в истории виден и сам платёж. Повторного прихода в кассу нет.",
    ],
  },
  {
    title:"Правка акта ущерба",icon:ShieldCheck,context:"Из 12 500 ₽ клиент уже внёс 4 000 ₽. Менеджер снижает сумму акта ниже платежа.",
    field:"Новая сумма акта",input:{initial:2500,max:3999},action:"Сохранить",
    source:()=>chip(8500),
    compare:n=>[
      <>{chip(0)}{line("Акт",n)}{line("Излишек",4000-n,"red")}</>,
      <>{chip(8500)}{line("Акт",12500)}{line("Внесено",4000)}</>,
      "Правка остановлена. Сначала нужно согласовать возврат или зачёт разницы "+rub(4000-n)+". Платёж сохранился.",
    ],
  },
  {
    title:"Ущерб по договорённости",icon:HandCoins,context:"Директор подтвердил снижение суммы ущерба. Клиент платит всю согласованную сумму.",
    field:"Новая сумма",input:{initial:2500,max:12499},action:"Принять оплату",
    source:()=>chip(12500,"По акту"),
    compare:n=>[
      <>{chip(12500-n)}{line("Снижение",0)}{line("Внесено",n)}</>,
      <>{chip(0)}{line("Снижение",12500-n)}{line("Внесено",n,"green")}</>,
      "В журнале остаётся причина снижения. В выручке только "+rub(n)+". При обычной частичной оплате остаток остаётся долгом.",
    ],
  },
  {
    title:"Похожее продление",icon:History,context:"Неделя за 3 500 ₽ уже оплачена. Менеджер снова выбирает те же дату и сумму.",
    field:"Второй платёж",input:{choices:["Ошибка ввода","Ещё перевод"]},
    source:()=>chip(3500,"Принято",false),
    compare:ok=>[
      <>{chip(7000,"Принято",false)}{line("Срок","14 дн.")}{line("Платежей","2")}</>,
      <>{chip(ok?7000:3500,"Принято",false)}{line("Срок",ok?"14 дн.":"7 дн.")}{line("Платежей",ok?"2":"1")}</>,
      "Форма показывает номер первого платежа. Второй срок можно добавить после сверки отдельного поступления.",
    ],
  },
  {
    title:"Пересчёт штрафа",icon:CalendarClock,context:"19 декабря вводим оплату от 15 декабря. За четыре дня начислено 1 200 ₽ штрафа.",
    field:"Оплаченный срок",input:{choices:["3 дня","1 день","2 дня","4 дня"]},
    source:()=>chip(3600),
    compare:i=>{
      const days=[3,1,2,4][i]!;
      return [
        <>{entry(days*600,"paid")}<p>Пересчёт штрафа не виден</p></>,
        <>{entry(days*600,"recalc",days)}{line("Штраф","−"+rub(days*300),"green")}</>,
        "Штраф уменьшился до "+rub((4-days)*300)+" из-за даты платежа. На штраф из денег клиента пошло 0 ₽. Раскройте запись для проверки.",
      ];
    },
  },
  {
    title:"Кто может откатить",icon:ShieldCheck,context:"Оплата закрыла долг. Уведомление быстрой отмены уже исчезло.",
    field:"Кто пробует отменить платёж из истории",input:{choices:["Администратор","Директор"]},
    source:()=>chip(0),
    compare:director=>[
      <>{chip(1800)}{entry(1800,"oldUndo")}</>,
      <>{chip(director?1800:0)}{director?entry(1800,"undo"):<p>Откат недоступен. Платёж сохранён.</p>}</>,
      "Из хронологии отменяет только директор. Администратор может быстро отменить свою последнюю операцию в течение 10 секунд.",
    ],
  },
  {
    title:"Сокращение срока",icon:CalendarDays,context:"Клиент оплатил 7 дней по 600 ₽. При сокращении срока разницу решили вернуть на депозит.",
    field:"Оставить дней",input:{initial:5,max:6,unit:"дн."},action:"Сократить",
    source:()=>chip(4200,"Платёж",false),
    compare:n=>[
      <>{chip(n*600,"Платёж",false)}{line("Стоимость",n*600)}<p>Сумма изменена</p></>,
      <>{chip(4200,"Платёж",false)}{line("Стоимость",n*600)}{line("Депозит",(7-n)*600,"green")}</>,
      "Исходный платёж сохранён. Возврат "+rub((7-n)*600)+" отражается отдельно.",
    ],
  },
];

// В ряде примеров меняется запись в истории или право доступа, а не сумма.
function outcomes(title:string,n:number):[string,string] {
  switch(title){
    case "Отмена в журнале":return ["Нет ссылки на платёж","Отменён платёж №71 · "+rub(n)];
    case "Период продления":return ["Весь договор с 07.08","Только продление с 16.12"];
    case "Часть суток":return ["Долг не изменился","Долг меньше на "+rub(n)];
    case "Часть паркинга":return ["Оплата отклонена","Зачтено "+rub(n)];
    case "Паркинг и продление":return n?["Две отдельные операции","Один общий платёж"]:["Паркинг уже списан","Обе части остановлены"];
    case "Оплата задним числом":return ["В журнале лишь "+(20-n)+".12","Оплачено 15.12 · до 18.12"];
    case "Проверка продления":return ["Включено в долг","Отправлено на сверку"];
    case "Остаток при замене":return ["Автоматически на депозит",n?"Менеджер выбрал депозит":"Выдача ждёт одобрения"];
    case "Прощение долга":return ["Как будто уже списали","Предварительный расчёт"];
    case "Платёж в должниках":return ["Взнос не принят","Зачтено в обоих разделах"];
    case "Откат оплаты":return ["В деле нет долга","Дело снова открыто"];
    case "Закрытое дело":return ["Лишнее погашение","Продление учтено отдельно"];
    case "Ущерб в хронологии":return ["В истории пропуск","Платёж виден в истории"];
    case "Правка акта ущерба":return ["Разница не учтена","Правка заблокирована"];
    case "Ущерб по договорённости":return ["Остаток попал в долг","Снижение учтено"];
    case "Похожее продление":return ["Без проверки",n?"Второй перевод подтверждён":"Дубль остановлен"];
    case "Пересчёт штрафа":return ["Причина не видна","Пересчёт за оплаченные дни"];
    case "Кто может откатить":return ["Откат без проверки роли",n?"Директор · запись №71":"Администратор · отказ"];
    case "Сокращение срока":return ["Изменён сам платёж","Разница на депозите"];
    default:throw new Error(title);
  }
}
function Version({fixed,children,caption}:{fixed?:boolean;children:ReactNode;caption:string}){
  const Icon=fixed?BadgeCheck:History;
  return <section className="pc-side" data-fixed={fixed}>
    <h5><Icon size={17}/>{fixed?"Исправлено":"Было"}</h5>
    <div className="pc-stage">
      <div className="pc-surround" aria-hidden="true">
        <KpiCard label="Аренда" value="№0275"/><KpiCard label="За сутки" value="600 ₽"/>
      </div>
      <div className="pc-total">{children}</div>
    </div>
    <div className="pc-caption">{caption}</div>
  </section>
}

function ComparisonExample({ example, viewed }: { example: Example;viewed:()=>void }) {
  const { field, input, compare } = example;
  const [draft, setDraft] = useState("initial" in input ? String(input.initial) : "0");
  const [run, setRun] = useState(0);

  const hint = useId();
  const invalid = "initial" in input && (!Number(draft) || Number(draft) > input.max);
  const value=invalid ? input.initial : Number(draft);
  const [before, after, why] = compare(value);
  const [previous,current]=outcomes(example.title,value);
  const unit = "max" in input ? input.unit ?? "₽" : "";
  return (
    <div className="min-w-0 self-center">
      <h4 className="pc-desktop font-display text-xl font-extrabold">{example.title}</h4>
      <div className="pc-context">
        <div><b>Аренда №0275 · до операции</b><p>{example.context}</p></div>
        {invalid?null:example.source(value)}
      </div>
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
                onChange={e => {setDraft(e.target.value.replace(/\D/g,""))}}
                className="h-full min-w-0 flex-1 bg-transparent text-right text-[17px] tabular-nums outline-none" />
              <span className="text-muted">{unit}</span>
            </span>
          </label>
          <button type="submit" disabled={invalid}
            className="flex min-h-11 items-center gap-2 rounded-xl bg-blue-600 px-4 font-bold text-white transition-colors hover:bg-blue-700 disabled:opacity-50">
            {example.action} <ArrowRight size={16} aria-hidden />
          </button>
        </form>
      )}
      <div aria-live="polite" aria-atomic="true">
        {invalid ? <p id={hint} className="mt-4 min-h-48 text-red-ink">
          Введите целое число от 1 до {input.max.toLocaleString("ru-RU")} {unit}
        </p> : (
          <div key={run} className="pc-comparison mt-4">
            <div className="grid grid-cols-2 gap-2 sm:gap-3">
              <Version caption={previous}>{before}</Version>
              <Version fixed caption={current}>{after}</Version>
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
  const [showFilter,setShowFilter]=useState(false);
  const [selected, setSelected] = useState(()=>examples.findIndex(e=>e.title==="Часть суток"));
  const {isFresh,markMany,markSeen}=useProgressSeen();
  const [filter,setFilter]=useState<ViewFilter>("all");
  const key=(e:Example)=>"fix-ui:"+e.title;
  const fresh=examples.filter(e=>isFresh(key(e))).length;
  const visible=examples.map((e,i)=>({e,i})).filter(({e,i})=>filter==="all"||
    (filter==="new"?(isFresh(key(e))||i===selected):!isFresh(key(e))));
  const example=examples[selected];
  function choose(i:number){setSelected(i);markSeen(key(examples[i]!))}
  function switchList(f:ViewFilter){
    setShowFilter(false);
    setFilter(f);
    setSelected(examples.findIndex(e=>f==="all"||isFresh(key(e))===(f==="new")));
  }
  const move=(delta:number)=>{
    const at=visible.findIndex(x=>x.i===selected);
    const next=visible[(at+delta+visible.length)%visible.length];
    if(next)choose(next.i);
  };
  return (
    <section className="pc rounded-[22px] border border-border bg-surface text-[14px] text-ink shadow-card-sm"
      aria-label="Сравнить расчёты по аренде">
      <style>{styles}</style>
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 sm:px-6">
        <h3 className="flex items-center gap-2 font-display text-lg font-extrabold">
          <ReceiptText aria-hidden className="text-blue-600" size={21} /> Исправленные баги
        </h3>
        <span className="pc-desktop text-[13px] font-semibold text-muted">Учебный режим · без записи в кассу</span>
        <span className="pc-mobile text-sm font-bold text-muted">Учебный режим</span>
        <button className="pc-mobile items-center gap-1 rounded-xl bg-blue-50 px-3 py-2 font-semibold text-blue-700" aria-expanded={showFilter} onClick={()=>setShowFilter(!showFilter)}>
          {filter==="all"?"Все "+examples.length:filter==="new"?"Новые "+fresh:"Просмотренные"} <ChevronDown size={16}/>
        </button>
      </header>
      <div className={cn("px-3 py-2 sm:px-6",!showFilter&&"pc-desktop")}>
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
              {title}{isFresh("fix-ui:"+title)&&<i aria-label="Новое" className="ml-auto size-2 shrink-0 rounded-full bg-blue-600"/>}
            </button>
          ))}
        </nav>
        <div className="pc-main min-w-0">
          <div className="pc-mobile mb-3 items-center gap-1.5">
            <button type="button" aria-label="Предыдущий пример" onClick={()=>move(-1)}><ChevronLeft size={18}/></button>
            <label className="relative min-w-0 flex-1">
              <select aria-label="Выберите пример" value={selected} onChange={e=>choose(Number(e.target.value))}
                className="h-11 w-full appearance-none truncate rounded-xl bg-blue-50 pl-2.5 pr-7 text-[13px] font-bold text-blue-700">
                {visible.map(({e:ex,i})=><option key={ex.title} value={i}>{ex.title}{isFresh(key(ex))?" •":""}</option>)}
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
.pc-main { padding: clamp(16px, 2cqw, 24px); width:100%; max-width: 1040px; margin:auto; }
.pc-mobile { display: none; }
.pc-mobile button { display:grid; place-items:center; width:42px; height:44px; border-radius:12px; background:hsl(var(--surface-soft)); }
.pc :is(button,summary,input,select):focus { outline:none; }
.pc :is(button,summary,select):focus-visible,[data-dev-tab]:focus-visible {outline:3px solid #82acff;outline-offset:1px}
.pc-layout nav{max-height:min(65dvh,670px)}
.pc nav button{min-height:42px;font-size:14px}
.pc-context{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#eff5ff;color:#203e6b;border-radius:16px;padding:14px;margin-top:12px}
.pc-context b{display:block;color:#2354c8;margin-bottom:4px}
.pc-context .pc-chip{min-width:132px;flex-shrink:0}
.pc .pc-main{margin-block:0}
.pc .pc-main select{font-size:15px}
.pc-side{min-width:0;border:1px solid #e3e9f4;background:#f6f8fc;border-radius:18px;padding:14px}
.pc-side[data-fixed]{border-color:#bce9d9;background:#f0fbf7}
.pc-side h5{display:flex;align-items:center;gap:6px;color:#576889;font-size:15px;font-weight:700;margin-bottom:10px}
.pc-side[data-fixed] h5{color:#067352}
.pc-side{display:flex;flex-direction:column;overflow:hidden}
.pc-stage{position:relative;isolation:isolate;padding:10px clamp(8px,3cqw,38px);overflow:clip;border-radius:12px}
.pc-surround{position:absolute;inset:12px -18%;display:flex;align-items:flex-start;justify-content:space-between;filter:blur(2.5px);opacity:.72;pointer-events:none;z-index:-1}
.pc-surround>div{min-width:132px;width:37%;background:white}
.pc-surround>div:first-child{text-align:right}
.pc-surround>div:last-child{text-align:left}
.pc-surround>div:first-child>*{justify-content:flex-end}
@container payments (min-width:880px){
 .pc>div.pc-desktop>div{display:flex;gap:14px;align-items:center}
 .pc>div.pc-desktop [role=group]{width:390px}
 .pc>div.pc-desktop button{margin:0}
}
.pc-total{display:grid;gap:9px;overflow-wrap:anywhere;box-shadow:0 6px 20px #16356114;background:white;border-radius:14px;padding:10px;position:relative}
.pc-caption{margin-top:auto;padding-top:12px;color:#8f4129;font-weight:700;text-align:center;line-height:1.35}
.pc-side[data-fixed] .pc-caption{color:#006d50}
.pc-side h5{color:#914931}
.pc-side:not([data-fixed]){background:#fbf5f1;border-color:#f0dfd6}
.pc-side .pc-total>.pc-chip:only-child{margin:-6px}
.pc-side .pc-chip>div{box-shadow:none;padding:6px}
@container payments (max-width:620px){
  .pc-stage{padding:4px}
  .pc-total{padding:6px}
  .pc-caption{padding-top:8px;font-size:13px}
  .pc-surround{inset:6px -56%}
}
.pc-total>div.flex{gap:4px;flex-wrap:wrap}
.pc-total>div.flex>span:last-child{white-space:nowrap;margin-left:auto}
.pc-chip>div{box-shadow:0 2px 6px #1a325008;background:white}
.pc-chip .uppercase{color:#677696;font-size:11px}
.pc-why{font-size:14px;line-height:1.5}
.pc .pc-side :is(.jr,.rf-window){width:100%;height:auto;max-height:none;box-shadow:none;border-radius:12px;margin:0;padding:0;container:sample / inline-size}
.pc-side .jr-row{width:100%;padding:10px;display:flex;gap:6px;align-items:center}
.pc-side .jr-record{min-width:0;flex:1;padding:0;border:0}
.pc-side .jr-main,.pc-side .jr-sub{flex-wrap:wrap;gap:3px 6px}
.pc-side .jr-main b,.pc-side .jr-sub>span{display:block;white-space:normal;overflow:visible}
.pc-side .jr-sub{font-size:12px}
.pc-event{font-size:13px;padding:8px}
.pc-event [data-rental-audit]>div,.pc-event [data-rental-audit] .flex{flex-wrap:wrap;padding:4px;gap:5px}
.pc-event .font-display{font-size:16px}
.pc-side .rf-window summary{padding:10px;gap:6px;flex-wrap:wrap}
.pc-side .rf-window summary>strong{white-space:nowrap;max-width:100%}
@container sample (max-width:275px){
  .pc-side .jr-row{flex-wrap:wrap;justify-content:space-between}
  .pc-side .jr-record{flex:1 0 100%;order:3}
  .pc-side .jr-main,.pc-side .jr-sub{display:grid;text-align:left}
  .pc-side .rf-window summary>span{flex-basis:100%}
  .pc-side .rf-window summary>i{display:none}
}
@container payments (max-width:879px){
  .pc-layout{display:block}
  .pc-desktop,.pc>header h3{display:none}
  .pc-mobile{display:flex}
  .pc>header{padding:6px 12px}
}
@container payments (max-width:620px){
  .pc .pc-main{padding:10px}
  .pc-context{padding:10px;gap:7px;margin-top:0;line-height:1.35}
  .pc-context b{font-size:12px}
  .pc-context .pc-chip{min-width:88px}
  .pc-chip>div{padding:9px}
  .pc-side{padding:7px;font-size:13px}
  .pc-side h5{font-size:14px;margin-bottom:7px}
  .pc [data-debt-line]{display:grid;gap:2px}
  .pc [data-debt-line]>span{font-size:16px}
  .pc [data-debt-line]>div>div:first-child{font-size:13px}
  .pc [data-debt-formula]{font-size:12px}
  .pc form,.pc fieldset,.pc-comparison,.pc-why{margin-top:10px}
  .pc form button{padding-inline:10px;gap:4px}
  .pc fieldset button{overflow-wrap:anywhere}
}
@container payments (max-width:325px){
  .pc-mobile button{width:32px}
  .pc [data-debt-formula]{min-height:32px}
  .pc-side .rf-window summary{padding:7px}
  .pc-side .rf-window summary>svg{width:13px}
  .pc form button svg,.pc-side h5 svg{display:none}
  .pc-side{padding:6px}
  .pc-side .pc-chip>div{padding:7px}
  .pc-side .pc-chip .font-display{font-size:17px}
}
@media (prefers-reduced-motion:no-preference) {
  @keyframes pc-in{from{opacity:0;transform:translateY(6px)}}
  .pc-side .pc-total{animation:pc-in .3s ease-out both}
  .pc-why{animation:pc-in .32s .15s ease-out both}
}
`;
