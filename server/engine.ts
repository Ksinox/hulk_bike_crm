import type { Sql, TransactionSql } from "postgres";
import { z } from "zod";
import {
  Issue,
  explain,
  pageSize,
  type Provider,
  type Channel,
  type Slot,
  type Chat,
  type Entry,
} from "./provider.js";
export type Actor = { org: string; id: number; manage: boolean };
export const settings = z.object({
  notify: z.boolean().default(true),
  members: z.array(z.number().int().positive()).default([]),
  assignee: z.number().int().positive().nullable().default(null),
  autoClient: z.boolean().default(false),
  autoDeal: z.boolean().default(false),
  autoTask: z.boolean().default(false),
  pipeline: z.enum(["Продажа", "Аренда"]).default("Продажа"),
});
type Rules = z.infer<typeof settings>;
export type Thread = {
  provider: Channel;
  id: string;
  account: string;
  remote: string;
  person: string | null;
  item: Chat["item"];
  name: string;
  assignee: number | null;
  client_id: number | null;
  deal_id: number | null;
  rental_id: number | null;
  loaded: number;
  complete: boolean;
};
export interface Host {
  clientPhones?(
    actor: Actor,
    client: number,
  ): Promise<(string | null)[] | null>;
  actor(req: import("fastify").FastifyRequest): Actor;
  people(
    org: string,
  ): Promise<{ id: number; name: string; manage?: boolean }[]>;
  context(actor: Actor, t: Thread, q: string): Promise<unknown>;
  action(
    sql: TransactionSql,
    actor: Actor,
    t: Thread,
    data: unknown,
  ): Promise<void>;
  first(
    sql: TransactionSql,
    org: string,
    t: Thread,
    rules: Rules,
  ): Promise<void>;
}
export type Options = {
  db: Sql;
  host: Host;
  provider: Provider;
  additionalProviders?: Provider[];
  slots: Slot[];
  org: string;
};
export class Engine {
  readonly providers: Map<Channel, Provider>;
  constructor(readonly options: Options) {
    const list = [options.provider, ...(options.additionalProviders ?? [])];
    this.providers = new Map(list.map((p) => [p.id, p]));
    const keys = new Set<string>();
    for (const s of options.slots.filter((s) => s.org === options.org)) {
      if (keys.has(s.key) || !this.providers.has(s.provider))
        throw new Error("Проверьте канал и уникальность ключа источника.");
      keys.add(s.key);
    }
  }
  provider(id: Channel) {
    const p = this.providers.get(id);
    if (!p) throw new Issue("Канал не настроен.", 409);
    return p;
  }
  private active = new Set<string>();
  private retries = new Map<string, number>();
  slot(org: string, key: string, expected?: Channel) {
    const slot = this.options.slots.find((s) => s.key === key && s.org === org);
    if (!slot || (expected && slot.provider !== expected))
      throw new Issue("Источник не настроен на сервере.", 409);
    return slot;
  }
  async changed(org: string) {
    await this.options.db`select pg_notify('msg_updates',${org})`;
  }
  async pull(id: string, older = false) {
    const { db, org } = this.options;
    const [t] =
      await db`select t.*,a.provider,a.slot,a.remote owner from msg_threads t join msg_accounts a on a.id=t.account where t.id=${id} and a.org=${org} and a.enabled`;
    if (!t || (older && t.complete)) return;
    const offset = older ? t.loaded : 0;
    const rows = await this.provider(t.provider).history(
      this.slot(org, t.slot, t.provider),
      t.owner,
      t.remote,
      offset,
    );
    await db.begin(async (tx) => {
      const [locked] =
        await tx`select loaded from msg_threads where id=${id} for update`;
      if (!locked || (older && locked.loaded !== offset)) return;
      await this.merge(tx, id, rows);
      const [count] =
        await tx`select count(*)::int n from msg_messages where thread=${id} and remote is not null`;
      await tx`update msg_threads set loaded=${count!.n},complete=complete or ${rows.length < pageSize},refreshed=now() where id=${id}`;
    });
  }
  private async merge(tx: TransactionSql, id: string, rows: Entry[]) {
    if (!rows.length) return;
    const values = rows
      .slice()
      .reverse()
      .map((m) => ({
        thread: id,
        remote: m.id,
        kind: m.kind,
        body: m.body,
        picture: m.picture ?? null,
        stamp: m.stamp,
        state: m.state,
        unread: m.kind === "in" && m.state !== "read",
      }));
    await tx`insert into msg_messages ${tx(values)} on conflict(thread,remote) do update set
 state=case when msg_messages.state='read' or (msg_messages.state='delivered' and excluded.state='sent') then msg_messages.state else excluded.state end,
 unread=msg_messages.unread and excluded.unread, picture=excluded.picture,body=excluded.body`;
    await tx`update msg_threads set preview=m.body,waiting=m.kind='in',updated=greatest(updated,m.stamp)
 from (select body,kind,stamp from msg_messages where thread=${id} and remote is not null order by stamp desc,id desc limit 1) m where id=${id}`;
  }
  private async sync(account: string) {
    const { db, host, org } = this.options;
    const [a] =
      await db`select * from msg_accounts where id=${account} and org=${org} and enabled`;
    if (!a) return;
    const s = this.slot(org, a.slot, a.provider),
      rules = settings.parse(a.settings);
    const pages = [0, ...(a.cursor_pos ? [a.cursor_pos] : [])];
    let changed = !!a.error || !a.synced;
    let next = 0;
    for (const offset of pages) {
      const chats = await this.provider(a.provider).chats(s, a.remote, offset);
      next = chats.length === pageSize ? offset + pageSize : 0;
      for (const chat of chats) {
        const [before] =
          await db`select id,updated,refreshed from msg_threads where account=${account} and remote=${chat.id}`;
        if (before?.refreshed && Number(before.updated) >= chat.updated)
          continue;
        const id = await db.begin(async (tx) => {
          const [t] = await tx<
            Thread[]
          >`insert into msg_threads(account,remote,person,name,avatar,item,updated,assignee)
 values(${account},${chat.id},${chat.person ?? null},${chat.name},${chat.avatar ?? null},${JSON.stringify(chat.item)},${chat.updated},${rules.assignee})
 on conflict(account,remote) do update set name=excluded.name,avatar=excluded.avatar,item=excluded.item,updated=excluded.updated,refreshed=null returning *`;
          if (
            !before &&
            (
              await tx`select 1 from msg_audit where thread=${t!.id} and action='Новый диалог'`
            ).length === 0
          ) {
            await host.first(tx, org, { ...t!, provider: a.provider }, rules);
            await tx`insert into msg_audit(account,thread,action) values(${account},${t!.id},'Новый диалог')`;
          }
          return t!.id;
        });
        await this.pull(id);
        changed = true;
      }
    }
    await db`update msg_accounts set synced=now(),error=null,cursor_pos=${next} where id=${account} and enabled`;
    if (changed) await this.changed(org);
  }
  private async dispatch(account: string) {
    const { db, org } = this.options;
    const [m] =
      await db`update msg_messages set state='sending',claimed=now(),attempts=attempts+1 where id=(
 select m.id from msg_messages m join msg_threads t on t.id=m.thread join msg_accounts a on a.id=t.account
 where a.id=${account} and a.org=${org} and a.enabled and
 (m.state='queued' or (m.state='sending' and m.claimed<now()-interval '45 seconds'))
 order by m.id limit 1 for update of m skip locked) returning *`;
    if (!m) return;
    try {
      const [a] =
        await db`select a.*,t.remote chat from msg_threads t join msg_accounts a on a.id=t.account where t.id=${m.thread} and a.enabled and a.org=${org}`;
      if (!a || !(await this.authorized(a.id, m.author)))
        throw new Issue("Доступ отозван.");
      const provider = this.provider(a.provider);
      const session = await provider.connect(
        this.slot(org, a.slot, a.provider),
      );
      if (session.id !== a.remote)
        throw new Issue("Сменился профиль. Отправка остановлена.", 409);
      const remote = await provider.send(
        this.slot(org, a.slot, a.provider),
        a.remote,
        a.chat,
        m.nonce,
        m.body,
        m.attachment ?? undefined,
      );
      await db.begin(async (tx) => {
        await tx`select id from msg_threads where id=${m.thread} for update`;
        const [echo] =
          await tx`delete from msg_messages where thread=${m.thread} and remote=${remote} and nonce is null returning state,picture`;
        await tx`update msg_messages set remote=${remote},state=${echo?.state ?? "sent"},picture=${echo?.picture ?? null},attachment=null,failure=null where id=${m.id}`;
        await tx`update msg_threads set updated=greatest(updated,${m.stamp}),waiting=false,preview=${m.body || "Фото"},refreshed=null where id=${m.thread}`;
      });
    } catch (e) {
      const retry =
        m.attempts < 3 &&
        (e instanceof TypeError ||
          (e instanceof DOMException && e.name === "TimeoutError") ||
          (e instanceof Issue && e.status === 502));
      await db`update msg_messages set state=${retry ? "sending" : "failed"},failure=${explain(e)},attachment=case when ${retry} then attachment else null end where id=${m.id}`;
    }
    await this.changed(org);
  }
  async authorized(account: string, user: number) {
    const { host, org, db } = this.options;
    const p = (await host.people(org)).find((x) => x.id === user);
    if (!p) return false;
    const [a] =
      await db`select settings from msg_accounts where org=${org} and id=${account} and enabled`;
    return (
      !!a && (!!p.manage || settings.parse(a.settings).members.includes(user))
    );
  }
  async tick(sendOnly = false) {
    const { db, org } = this.options;
    const accounts =
      await db`select id from msg_accounts where org=${org} and provider in ${db([...this.providers.keys()])} and enabled`;
    await Promise.all(
      accounts.map(async ({ id }) => {
        const key = String(sendOnly) + id;
        if (
          this.active.has(key) ||
          (!sendOnly && (this.retries.get(id) ?? 0) > Date.now())
        )
          return;
        this.active.add(key);
        try {
          if (sendOnly) await this.dispatch(id);
          else await this.sync(id);
        } catch (e) {
          this.retries.set(id, Date.now() + 60000);
          await db`update msg_accounts set error=${explain(e)} where id=${id} and enabled`;
          await this.changed(org);
        } finally {
          this.active.delete(key);
        }
      }),
    );
  }
}
