import { sql } from "drizzle-orm";
import { db } from "../db/index.js";
import type { activityLog } from "../db/schema.js";
import { historicalBackdate, type HistoricalPayment } from "./historicalBackdate.js";
type LogRow = typeof activityLog.$inferSelect;
export async function paymentPeriods(rows: LogRow[], conn: Pick<typeof db,"execute"> = db) {
  const relevant = rows.filter(row => {
    const m = row.meta as Record<string,unknown> | null;
    return row.entity === "rental" && !m?.backdate && !m?.paidPeriod && !m?.depositSpent &&
      (row.action === "rental_extended" || (row.action === "debt_payment" && (m?.kind === "overdue_days_payment" || m?.kind === "overdue_fine_payment")));
  });
  if (!relevant.length) return rows;
  const ids = sql.join(relevant.map(r=>sql`${r.id}::bigint`),sql`,`);
  const result = await conn.execute<{id:number; method:string; period:unknown; audit:HistoricalPayment|null}>(sql`
    with matches as (
      select l.id, l.created_at, l.entity_id, l.action, l.meta,
        p.id as payment_id, p.method, p.type, p.amount, p.rollback_snapshot as snap,
        (l.created_at at time zone 'Europe/Moscow')::date as entered_on,
        (p.paid_at at time zone 'Europe/Moscow')::date as paid_on,
        count(*) over (partition by l.id) as candidates
      from activity_log l
      join payments p on p.rental_id=l.entity_id and p.paid and p.paid_at is not null
        and p.created_at between l.created_at - interval '2 seconds' and l.created_at
      where l.id in (${ids}) and (l.meta->>'paymentId' is null or l.meta->>'paymentId'=p.id::text)
        -- Обратная однозначность тоже важна. Дубликат события может быть на
        -- соседней странице, поэтому сверяем его независимо от фильтра ленты.
        and not exists (
          select 1 from activity_log other where other.entity='rental' and other.entity_id=l.entity_id
            and other.action=l.action and other.id<>l.id
            and other.created_at between p.created_at and p.created_at+interval '2 seconds'
            and other.meta->>'kind' is not distinct from l.meta->>'kind'
            and other.meta->>'amount' is not distinct from l.meta->>'amount'
            and other.meta#>>'{diff,endPlannedAt,from}' is not distinct from l.meta#>>'{diff,endPlannedAt,from}'
        )
        and (
        (p.type='fine' and l.action='debt_payment' and l.meta->>'kind'='overdue_fine_payment'
          and p.rollback_snapshot->>'payKind'='overdue_fine'
          and p.amount::text=l.meta->>'amount' and exists (
            select 1 from debt_entries e where e.rental_id=l.entity_id
              and e.id::text=p.rollback_snapshot->>'debtEntryId'
              and e.kind='overdue_fine_payment' and e.amount=p.amount))
        or (p.type='rent' and l.action='rental_extended' and p.rollback_snapshot is null
          and (p.paid_at at time zone 'Europe/Moscow')::date < (l.created_at at time zone 'Europe/Moscow')::date
          and p.amount=(l.meta#>>'{diff,sum,to}')::numeric-(l.meta#>>'{diff,sum,from}')::numeric)
        or (p.type='rent' and p.rollback_snapshot->>'endPlannedAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' and (
          (l.action='debt_payment' and l.meta->>'kind'='overdue_days_payment' and p.rollback_snapshot->>'payKind'='overdue_days'
           and (l.meta->>'endPlannedShift')::int>0
           and exists (select 1 from debt_entries e where e.rental_id=l.entity_id
            and e.id::text=p.rollback_snapshot->>'debtEntryId' and e.amount::text=l.meta->>'amount'
            and e.kind='overdue_days_payment' and coalesce(e.fine_basis->>'dayDelta','0')='0'
            and (e.amount=p.amount or (
              e.amount>p.amount and p.rollback_snapshot->>'residualToDeposit'=(e.amount-p.amount)::text
              and l.meta->>'residualToDeposit'=(e.amount-p.amount)::text
            ) or (
              -- Раньше остаток суммы мог пойти на штраф той же операцией.
              -- Требуем однозначную пару и запись переноса именно за оплаченные дни.
              e.amount>p.amount and p.rollback_snapshot->>'residualToDeposit'='0'
              and exists (select 1 from debt_entries c where c.rental_id=p.rental_id
                and c.id::text=p.rollback_snapshot->>'carryEntryId' and c.kind='overdue_fine_carry'
                and c.fine_basis->>'days'=l.meta->>'endPlannedShift')
              and 1=(select count(*) from payments f join debt_entries fe
                on fe.rental_id=f.rental_id and fe.id::text=f.rollback_snapshot->>'debtEntryId'
                and fe.kind='overdue_fine_payment' and fe.amount=f.amount
                where f.rental_id=p.rental_id and f.type='fine' and f.paid and f.paid_at=p.paid_at
                  and f.created_at between l.created_at - interval '2 seconds' and l.created_at
                  and f.method=p.method and f.amount=e.amount-p.amount)
            ))))
          or (l.action='rental_extended' and p.rollback_snapshot->>'kind'='extend'
           and p.rollback_snapshot->>'endPlannedAt'=l.meta#>>'{diff,endPlannedAt,from}'
           and p.rollback_snapshot->>'extraDays'=l.meta->>'extraDays'
           and p.amount=(l.meta#>>'{diff,sum,to}')::numeric-(l.meta#>>'{diff,sum,from}')::numeric)
        ))
      )
    ), unique_match as (
      select *, case when action='debt_payment' and type='rent'
        then (meta->>'amount')::numeric-amount-coalesce((snap->>'residualToDeposit')::numeric,0)
        else 0 end as paired_fine
      from matches where candidates=1
    )
    select m.id, m.method, case when m.type='rent' and m.snap is not null then jsonb_build_object(
      'paymentId', m.payment_id, 'endBefore', ((m.snap->>'endPlannedAt')::timestamptz at time zone 'Europe/Moscow')::date,
      'paidOn', m.paid_on, 'amount', m.amount, 'finePaid', m.paired_fine,
      'days', coalesce(m.meta->'endPlannedShift',m.meta->'extraDays')
    ) end as period,
    case when m.paid_on<m.entered_on and m.paired_fine>=0 then jsonb_build_object(
      'paymentId', m.payment_id, 'enteredOn', m.entered_on, 'paidOn', m.paid_on,
      'rentPaid', case when m.type='rent' then m.amount else 0 end,
      'finePaid', case when m.type='fine' then m.amount else m.paired_fine end,
      'snapshot', case when m.snap is not null then jsonb_build_object(
        'kind',m.snap->'kind', 'payKind',m.snap->'payKind', 'endPlannedAt',m.snap->'endPlannedAt',
        'debtEntryId',m.snap->'debtEntryId', 'carryEntryId',m.snap->'carryEntryId',
        'rate',m.snap->'rate','rateUnit',m.snap->'rateUnit','equipmentJson',m.snap->'equipmentJson'
      ) end,
      'ledger', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id',e.id,'createdAt',e.created_at,'kind',e.kind,'amount',e.amount,
          'appliedToEndPlanned',e.applied_to_endplanned,'fineBasis',e.fine_basis
        ) order by e.id)
        from debt_entries e where e.rental_id=m.entity_id and e.created_at<=m.created_at
          and e.kind::text like 'overdue_%' and m.type='rent'
      ),'[]'::jsonb)
    ) end as audit
    from unique_match m
  `);
  const periods = new Map(result.map(r=>[Number(r.id),r]));
  // Исторические платежи после отмены уже отсутствуют в payments.
  const missing = relevant.filter(row=>!periods.has(row.id));
  if (missing.length) {
    const saved = await conn.execute<{id:number; period:unknown; audit:unknown}>(sql`
      select (meta->>'activityId')::bigint id, meta->'originalPeriod' as period, meta->'originalBackdate' as audit
      from activity_log where entity='rental' and action='payment_rolled_back'
        and meta->>'activityId' in (${sql.join(missing.map(r=>sql`${String(r.id)}`),sql`,`)})
    `);
    const snapshots = new Map(saved.map(r=>[Number(r.id),r]));
    rows=rows.map(row=>{
      const snapshot=snapshots.get(row.id);
      if (!snapshot) return row;
      return {...row,meta:{...row.meta as object,paidPeriod:snapshot.period,backdate:snapshot.audit}};
    });
  }
  return rows.map(row=>{
    const matched = periods.get(row.id);
    if (!matched) return row;
    const meta = row.meta as object;
    const backdate = matched.audit && historicalBackdate(matched.audit,meta);
    return {...row,meta:{method:matched.method,...meta,...(matched.period ? {paidPeriod:matched.period}:{}),...(backdate ? {backdate}:{})}};
  });
}
