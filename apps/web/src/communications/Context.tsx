import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Plus, X } from "lucide-react";
import {
  useAction,
  useDelay,
  Notice,
  person,
  prefix,
  root,
  type Detail,
  type Summary,
  type Host,
} from "./data";
const statuses: Record<string, string> = {
  draft: "Черновик",
  contract: "Договор",
  signed: "Подписана",
  cancelled: "Отменена",
  active: "Активна",
  completed: "Завершена",
  overdue: "Просрочена",
};
export function Context({
  host: h,
  data,
  detail,
  close,
}: {
  host: Host;
  data: Summary;
  detail: Detail;
  close: () => void;
}) {
  const { thread: t, context: c } = detail;
  const account = data.accounts.find((a) => a.id === t.account)!;
  const send = useAction(h);
  const [q, setQ] = useState(""),
    query = useDelay(q);
  const path = "threads/" + t.id;
  const search = useQuery({
    queryKey: [...prefix(h), "search", t.id, query],
    queryFn: () =>
      h.get<Detail>(root + path + "?q=" + encodeURIComponent(query)),
    enabled: query.trim().length > 1 && !c.client,
  });
  const [phone, setPhone] = useState("");
  const [task, setTask] = useState("");
  const [due, setDue] = useState(() =>
    new Date(Date.now() + 3600000 - new Date().getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16),
  );
  const act = (body: unknown, op = "crm") =>
    send.mutate(
      { path: path + "/" + op, body },
      { onSuccess: () => setTask("") },
    );
  return (
    <aside className="im-context">
      <header>
        <h2>Клиент и сделка</h2>
        <button aria-label="Закрыть сведения" onClick={close}>
          <X />
        </button>
      </header>
      {send.error && <Notice error={send.error} />}
      <div className="im-scroll">
        <section>
          {c.client ? (
            <>
              <button
                className="im-link"
                onClick={() => h.open("client", c.client!.id)}
              >
                {c.client.name}
                <ArrowUpRight />
              </button>
              <p>{c.client.phone || "Телефон не указан"}</p>
            </>
          ) : (
            <>
              <b>{t.name}</b>
              <details>
                <summary>Привязать клиента</summary>
                <input
                  type="search"
                  aria-label="Имя или телефон"
                  maxLength={80}
                  placeholder="Имя или телефон"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
                {search.error && <Notice error={search.error} />}
                {search.data?.context.clients?.map((x) => (
                  <button
                    className="im-link"
                    key={x.id}
                    onClick={() => act({ type: "client", id: x.id })}
                  >
                    {x.name} · {x.phone}
                  </button>
                ))}
                {search.data && !search.data.context.clients?.length && (
                  <p>Совпадений нет</p>
                )}
              </details>
              <details>
                <summary>Создать клиента</summary>
                <input
                  type="tel"
                  placeholder="Телефон, если известен"
                  aria-label="Телефон"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <button
                  disabled={send.isPending}
                  className="im-primary"
                  onClick={() => act({ type: "client", phone })}
                >
                  Сохранить клиента
                </button>
              </details>
            </>
          )}
        </section>
        <section>
          <small>Авито · {account.alias || account.name}</small>
          {t.item.photo && (
            <img
              src={t.item.photo}
              alt="Объявление"
              referrerPolicy="no-referrer"
              loading="lazy"
            />
          )}
          {t.item.url ? (
            <a href={t.item.url} target="_blank" rel="noreferrer">
              {t.item.title || "К объявлению"} ↗
            </a>
          ) : (
            <b>{t.item.title || "Объявление недоступно"}</b>
          )}
          <p>{t.item.price}</p>
        </section>
        <section>
          <label>
            Ответственный
            <select
              value={t.assignee ?? ""}
              onChange={(e) =>
                act({ assignee: +e.target.value || null }, "change")
              }
            >
              <option value="">Не назначен</option>
              {data.people
                .filter(
                  (p) => p.manage || account.settings.members.includes(p.id),
                )
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Этап обращения · {account.settings.pipeline}
            <select
              value={t.stage}
              onChange={(e) => act({ stage: e.target.value }, "change")}
            >
              {["Новое", "В работе", "Ждём клиента", "Завершено"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Теги
            <input
              key={t.tags}
              placeholder="Через запятую"
              maxLength={200}
              defaultValue={t.tags}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              onBlur={(e) => {
                if (e.target.value !== t.tags)
                  act({ tags: e.target.value }, "change");
              }}
            />
          </label>
        </section>
        {c.client && (
          <>
            <section>
              <b>Сделки</b>
              {(["deal", "rental"] as const).map((type) => {
                const id = type === "deal" ? t.deal_id : t.rental_id,
                  items = (type === "deal" ? c.deals : c.rentals) ?? [],
                  title = type === "deal" ? "Продажа" : "Аренда";
                return (
                  <div key={type}>
                    {items.map((d) => (
                      <div key={d.id}>
                        <button
                          className="im-link"
                          onClick={() => h.open(type, d.id)}
                        >
                          {title} №{d.id} · {statuses[d.status] || d.status}
                          <ArrowUpRight />
                        </button>
                        {id === d.id ? (
                          <small>Связана с диалогом</small>
                        ) : (
                          !id && (
                            <button onClick={() => act({ type, id: d.id })}>
                              Привязать
                            </button>
                          )
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
              {!t.deal_id && (
                <button
                  className="im-link"
                  disabled={send.isPending}
                  onClick={() => act({ type: "deal" })}
                >
                  <Plus />
                  Создать сделку
                </button>
              )}
            </section>
            <section>
              <b>Задачи</b>
              {c.tasks?.map((x, i) => (
                <p key={i}>
                  {x.done ? "Выполнено · " : ""}
                  {x.title}
                  <small>{new Date(x.due_at).toLocaleString("ru")}</small>
                </p>
              ))}
              <details>
                <summary>Создать задачу</summary>
                <input
                  placeholder="Что сделать"
                  aria-label="Задача"
                  maxLength={200}
                  value={task}
                  onChange={(e) => setTask(e.target.value)}
                />
                <input
                  type="datetime-local"
                  aria-label="Срок"
                  value={due}
                  onChange={(e) => setDue(e.target.value)}
                />
                <button
                  className="im-primary"
                  disabled={!task.trim() || !due || send.isPending}
                  onClick={() =>
                    act({
                      type: "task",
                      title: task,
                      due: new Date(due).toISOString(),
                    })
                  }
                >
                  Добавить задачу
                </button>
              </details>
            </section>
          </>
        )}
        <section>
          <b>История</b>
          {detail.log.length ? (
            detail.log.map((x, i) => (
              <p key={i}>
                {x.action}
                <small>
                  {person(data, x.actor)} ·{" "}
                  {new Date(x.at).toLocaleString("ru")}
                </small>
              </p>
            ))
          ) : (
            <small>Пока нет действий</small>
          )}
        </section>
      </div>
    </aside>
  );
}
