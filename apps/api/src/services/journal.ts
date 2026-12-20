import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { activityLog as log } from "../db/schema.js";

const day = z.string().date();
const number = z.coerce.number().int().positive().safe();
export const journalQuery = z.object({
  limit: number.max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
  through: number.optional(),
  order: z.enum(["asc","desc"]).optional(),
  category: z.enum(["created","payment","parking","extend","swap","equipment","damage",
    "complete","rollback","scooter","approved","documents","buyout","sales","finance","notes","changes","service","deposit"]).optional(),
  from: day.optional(), to: day.optional(),
  section: z.enum(["sales","buyout"]).optional(),
  subject: z.enum(["rental","client","deal"]).optional(), subjectId: number.optional(),
  role: z.enum(["admin","creator","director","mechanic","accountant","system"]).optional(),
  actor: number.optional(),
}).refine(q => (q.subject !== "deal" || !!q.section) && !!q.subject === !!q.subjectId && !(q.from && q.to && q.from > q.to));

// Ограничение раздела независимо от смены фильтра, номера страницы и поиска.
// Удалённую сделку можно найти по её номеру даже после удаления самой строки.
export function dealSection(section: "sales" | "buyout", id?: number): SQL {
  const sales = section === "sales";
  const direct = sales ? "sale_deal" : "buyout";
  const extra = sales ? sql`${log.entity}='sale_manager' or (${log.entity}='user' and ${log.action}='settings_changed' and ${log.summary} like 'Продажи · %')`
    : sql`${log.action}='buyout_markups_changed'`;
  const metaId = sales ? sql`${log.meta}->>'dealId'` : sql`${log.meta}->>'buyoutId'`;
  const prefix = "/api/" + section + "/";
  return sql`(
    (${log.entity}=${direct} ${id ? sql`and ${log.entityId}=${id}` : sql``})
    or (${log.entity}='scooter' and ${metaId} ${id ? sql`= ${String(id)}` : sql`is not null`})
    or (${log.entity}='approval' and exists (
      select 1 from approval_requests ar where ar.id=${log.entityId}
        and ar.payload_json->>'u' like ${prefix + "%"}
        ${id ? sql`and split_part(ar.payload_json->>'u','/',4)='deals'
          and split_part(ar.payload_json->>'u','/',5)=${String(id)}` : sql``}
    ))
    ${id ? sql`` : sql`or (${extra})`}
  )`;
}

// У старых подписаний взнос есть в тексте или в отдельной записи платежа.
// Учитываем действие один раз, даже когда у выкупа есть несколько оплат.
function hasDownPayment(): SQL {
  return sql`(${log.entity}='buyout' and ${log.action}='signed' and (
    ${log.meta}->>'downPayment' ~ '^[1-9][0-9]*$'
    or (${log.meta}->>'downPayment' is null and (
      ${log.summary} ~ ' · взнос [1-9]' or exists (
        select 1 from buyout_payments bp where bp.deal_id=${log.entityId}
         and bp.kind='down_payment' and bp.amount>0
      )
    ))
  ))`;
}

// Продление и его оплата могут быть одним событием. Отбираем исходную
// строку один раз, даже если у квитанции несколько способов оплаты.
// Для прежней формы без paymentId требуем единственного кандидата по
// сумме и сроку. Раздельное подтверждение платежа остаётся своим событием.
function paidExtension(): SQL {
  const m=log.meta;
  return sql`(${log.entity}='rental' and ${log.action}='rental_extended' and 1=(
    select count(*) from payments p
    where p.rental_id=${log.entityId} and p.type='rent' and p.paid and p.paid_at is not null and p.amount>0
      and (
        (p.id::text=${m}->>'paymentId' and p.rollback_snapshot->>'kind'='extend'
          and p.rollback_snapshot->>'extraDays'=${m}->>'extraDays'
          and p.rollback_snapshot->>'receiptAmount'=${m}->>'amount')
        or (${m}->>'paymentId' is null
          and p.created_at between ${log.createdAt}-interval '2 seconds' and ${log.createdAt}
          and p.amount=case when ${m}#>>'{diff,sum,to}' ~ '^[0-9]+$' and ${m}#>>'{diff,sum,from}' ~ '^[0-9]+$'
            then (${m}#>>'{diff,sum,to}')::numeric-(${m}#>>'{diff,sum,from}')::numeric end
          and (p.rollback_snapshot is null or (
            p.rollback_snapshot->>'kind'='extend'
            and p.rollback_snapshot->>'endPlannedAt'=${m}#>>'{diff,endPlannedAt,from}'
            and p.rollback_snapshot->>'extraDays'=${m}->>'extraDays')))
      )
      and not exists (select 1 from activity_log a where a.entity='payment'
        and a.entity_id=p.id and a.action in ('created','paid','payment'))
      and not exists (
        select 1 from activity_log a where a.entity='rental' and a.entity_id=p.rental_id
        and a.id<>${log.id} and (
          (a.action in ('payment','debt_payment','rental_extended') and a.meta->>'paymentId'=p.id::text)
          or (a.action='rental_extended' and a.created_at between p.created_at and p.created_at+interval '2 seconds'
            and a.meta#>>'{diff,endPlannedAt,from}'=${m}#>>'{diff,endPlannedAt,from}')))
  ))`;
}

export function categoryCondition(key: NonNullable<z.infer<typeof journalQuery>["category"]>): SQL {
  const a=log.action, e=log.entity, m=log.meta;
  switch (key) {
    case "created": return sql`${a} in ('created','created_from_application','service_order_created','application_submitted')`;
    // Разнос платежа из дела по аренде и паркингу не является ещё одним поступлением.
    case "payment": return sql`(
      (${e} = 'debtor' and ${a} = 'payment_received')
      or (${e} in ('client','damage_report','buyout') and ${a}='payment')
      or (${e}='buyout' and ${a}='closed' and (${m}->>'amount') ~ '^[1-9][0-9]*$')
      or (${e}='sale_deal' and ${a}='signed')
      or ${hasDownPayment()}
      or ${paidExtension()}
      or (${e}='service_order' and ${a}='service_order_paid')
      or (${e}='rental' and ${a} in ('payment','debt_payment','damage_payment','parking_paid','security_topped_up')
          and ${m}->>'debtorId' is null and coalesce(${m}->>'parkingTitle','') <> 'Оплата паркинга в «Должниках»')
      or (${e}='payment' and ${a} in ('created','paid','payment'))
    )`;
    case "parking": return sql`(${a} like 'parking%' or (${a} in ('action_rolled_back','payment_rolled_back')
        and (coalesce(${m}->>'kind','') like 'parking%' or ${m}->>'type'='parking'))
        or (${e}='approval' and exists (select 1 from approval_requests ar where ar.id=${log.entityId}
            and ar.payload_json->>'u' like '/api/rentals/%/parking%')))`;
    case "extend": return sql`${a} like '%extend%'`;
    case "swap": return sql`${a} like '%swap%'`;
    case "equipment": return sql`(${a} like '%equipment%' or ${e}='equipment')`;
    case "damage": return sql`(${e} in ('damage_report','debtor') or ${a} like '%damage%' or ${a} like '%debt%' or ${a} like '%overdue%')`;
    case "complete": return sql`${a} in ('completed','closed','service_order_completed','defaulted')`;
    case "rollback": return sql`(${a} like '%rolled_back' or ${a} in ('revert_completion','cancelled','archived','restored','payout_undo','service_order_uncompleted','parking_deleted','scooter_swap_deleted','deleted','debt_entry_deleted','document_snapshot_deleted'))`;
    case "scooter": return sql`(${e} = 'scooter' or ${a} like '%scooter%')`;
    case "approved": return sql`(${e}='approval' or ${m}->>'directorApproved'='true')`;
    case "documents": return sql`(${a} like 'document_%' or ${a}='contract_generated' or ${e}='document_template')`;
    case "buyout": return sql`${e}='buyout'`;
    case "sales": return sql`${e} in ('sale_deal','sale_manager')`;
    case "finance": return sql`${e}='finance'`;
    case "notes": return sql`${a} like 'note_%'`;
    case "service": return sql`${e} in ('service_order','service_mechanic','repair_job','maintenance')`;
    case "deposit": return sql`(${a} like 'deposit_%' or ${m}->>'method'='deposit' or ${m}->>'depositSpent' ~ '^[1-9][0-9]*$' or ${m}->>'depositReturned' ~ '^[1-9][0-9]*$'
      or (${e}='sale_deal' and ${a} in ('cancelled','deleted')
        and ${m}->>'depositReturned' is null and ${log.summary} ~ '^Возвращено на депозит [1-9]')
      or ${m}->>'refundTo'='deposit' or (${m}->>'earlyCredit') ~ '^[1-9][0-9]*$' or (${m}->>'refund') ~ '^[1-9][0-9]*$')`;
    case "changes": return sql`(${a} in ('updated','payment_method_changed','payment_due_changed','payment_check','plan_set','identity_changed','mileage_corrected','service_order_updated','agreement') or ${a} like '%_changed')`;
  }
}

// Одинаковые номера в разных таблицах не означают связь. Ни поиск, ни карточка
// события не определяют клиента по тексту комментария или ФИО.
export function journalLinks(where: SQL) {
  return sql`select a.id, coalesce(
        case when a.entity in ('sale_deal','buyout') and a.meta->>'clientId' ~ '^[1-9][0-9]{0,14}$' then (a.meta->>'clientId')::bigint end,
        case when a.entity in ('sale_deal','buyout') and a.action='deleted' and a.meta->'snapshot'->>'clientId' ~ '^[1-9][0-9]{0,14}$' then (a.meta->'snapshot'->>'clientId')::bigint end,
        r.client_id,d.client_id,b.client_id,s.client_id,so.client_id,
        ca.client_id,
        case when a.entity='client' and a.action not in ('application_submitted','application_deleted') then a.entity_id end,
        case when ar.path ~ '^/api/clients/[0-9]+(/|$)' then split_part(ar.path,'/',4)::bigint end,
        case when a.meta->>'clientId' ~ '^[1-9][0-9]{0,14}$' then (a.meta->>'clientId')::bigint end
      ) client_id,
      r.id rental_id, d.id debtor_id, d.case_number, b.id buyout_id, s.id sale_id,
      dr.id report_id, a.meta->'applied' applied, a.entity, a.action, a.entity_id,
      case when a.entity='debtor' and a.action='payment_received' then a.meta->>'receiptId' end receipt_id
    from activity_log a
    left join (select id,payload_json->>'u' path from approval_requests) ar
      on a.entity='approval' and ar.id=a.entity_id
    left join client_applications ca on a.entity='client' and a.action in ('application_submitted','application_deleted') and ca.id=a.entity_id
    left join service_orders so on a.entity='service_order' and so.id=a.entity_id
    left join debtors d on d.id=case
      when a.entity='debtor' then a.entity_id
      when ar.path ~ '^/api/debtors/[0-9]+(/|$)' then split_part(ar.path,'/',4)::bigint
      when a.meta->>'debtorId' ~ '^[1-9][0-9]{0,14}$' then (a.meta->>'debtorId')::bigint end
    left join sale_deals s on s.id=case
      when a.entity='sale_deal' then a.entity_id
      when ar.path ~ '^/api/sales/deals/[0-9]+(/|$)' then split_part(ar.path,'/',5)::bigint
      when a.entity='scooter' and a.meta->>'dealId' ~ '^[1-9][0-9]{0,14}$' then (a.meta->>'dealId')::bigint end
    left join buyout_deals b on b.id=case
      when a.entity='buyout' then a.entity_id
      when ar.path ~ '^/api/buyout/deals/[0-9]+(/|$)' then split_part(ar.path,'/',5)::bigint
      when a.meta->>'buyoutId' ~ '^[1-9][0-9]{0,14}$' then (a.meta->>'buyoutId')::bigint
      else d.buyout_deal_id end
    left join payments p on p.id=case when a.entity='payment' then a.entity_id
      when ar.path ~ '^/api/payments/[0-9]+(/|$)' then split_part(ar.path,'/',4)::bigint end
    left join damage_reports dr on dr.id=case
      when a.entity='damage_report' then a.entity_id
      when ar.path ~ '^/api/damage-reports/[0-9]+(/|$)' then split_part(ar.path,'/',4)::bigint
      when a.meta->>'damageReportId' ~ '^[1-9][0-9]{0,14}$' then (a.meta->>'damageReportId')::bigint
      else coalesce(d.damage_report_id,p.damage_report_id) end
    left join rentals r on r.id=case
      when a.entity='rental' then a.entity_id
      when ar.path ~ '^/api/rentals/[0-9]+(/|$)' then split_part(ar.path,'/',4)::bigint
      when a.meta->>'rentalId' ~ '^[1-9][0-9]{0,14}$' then (a.meta->>'rentalId')::bigint
      else coalesce(dr.rental_id,d.related_rental_id,p.rental_id) end
    where ${where}`;
}

export function journalSubject(kind: "client"|"rental",id:number) {
  const links=journalLinks(sql`true`);
  if (kind==="client") return sql`${log.id} in (select l.id from (${links}) l where l.client_id=${id})`;
  return sql`${log.id} in (
    with recursive linked(id,client_id,parent_rental_id) as (
      select id,client_id,parent_rental_id from rentals where id=${id}
      union
      select r.id,r.client_id,r.parent_rental_id from rentals r join linked l
      on r.client_id=l.client_id and (r.id=l.parent_rental_id or r.parent_rental_id=l.id)
    )
    select l.id from (${links}) l where l.rental_id in (select id from linked)
      or (l.entity='client' and l.action='payment' and exists (
        select 1 from jsonb_array_elements(case when jsonb_typeof(l.applied)='array' then l.applied else '[]'::jsonb end) entry
        join linked on entry->>'rentalId'=linked.id::text and linked.client_id=l.client_id))
  )`;
}
