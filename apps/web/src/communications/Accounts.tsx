import { useState } from "react";
import { ArrowLeft, Plus } from "lucide-react";
import {
  Avatar,
  label,
  Notice,
  useAction,
  type Account,
  type Host,
  type Summary,
} from "./data";
export function Accounts({
  host,
  data,
  back,
}: {
  host: Host;
  data: Summary;
  back: () => void;
}) {
  const action = useAction(host);
  const [add, setAdd] = useState(!data.accounts.length);
  const [selected, select] = useState("");
  const a = data.accounts.find((x) => x.id === selected);
  const [choose, setChoose] = useState(false);
  const [confirm, setConfirm] = useState(false);
  function close() {
    select("");
    setAdd(false);
    action.reset();
    setConfirm(false);
  }
  return (
    <section className="im-settings">
      <header>
        <button
          aria-label="Назад"
          onClick={() =>
            a || (add && data.accounts.length) ? close() : back()
          }
        >
          <ArrowLeft />
        </button>
        <h2>{a ? label(a) : add ? "Подключить аккаунт" : "Аккаунты"}</h2>
      </header>
      {action.error && <Notice error={action.error} />}
      {action.data?.revoked === false && (
        <div role="alert" className="im-error">
          Доступ в CRM закрыт. Завершите сессию в источнике вручную.
        </div>
      )}
      {a ? (
        <RulesForm
          key={a.id}
          data={data}
          a={a}
          busy={action.isPending}
          save={(body) =>
            action.mutate(
              { path: "accounts/" + a.id, body },
              { onSuccess: close },
            )
          }
        >
          <button
            type="button"
            disabled={action.isPending}
            onClick={() =>
              action.mutate(
                { path: "connect", body: { slot: a.slot } },
                { onSuccess: close },
              )
            }
          >
            Переподключить
          </button>
          {a.enabled && (
            <button
              type="button"
              className="im-danger"
              disabled={action.isPending}
              onClick={() =>
                confirm
                  ? action.mutate(
                      { path: "accounts/" + a.id, body: { disconnect: true } },
                      {
                        onSuccess: () => {
                          select("");
                          setConfirm(false);
                        },
                      },
                    )
                  : setConfirm(true)
              }
            >
              {confirm ? "Подтвердить отключение" : "Отключить"}
            </button>
          )}
        </RulesForm>
      ) : add ? (
        <div className="im-stack">
          <button
            className="im-line"
            aria-expanded={choose}
            onClick={() => setChoose(!choose)}
          >
            <b>Авито</b>
            <Plus />
          </button>
          {choose && (
            <>
              <p>
                Выберите профиль, авторизованный в вашем источнике. Пароль Авито
                в CRM не требуется.
              </p>
              {!data.slots.length && (
                <p role="status">
                  На сервере нет подключённых источников Авито. Обратитесь к
                  администратору.
                </p>
              )}
              {data.slots.map((s) => (
                <button
                  className="im-line"
                  key={s.key}
                  disabled={action.isPending}
                  onClick={() =>
                    action.mutate(
                      { path: "connect", body: { slot: s.key } },
                      { onSuccess: close },
                    )
                  }
                >
                  {s.label} {s.test ? "· Тест" : ""}
                </button>
              ))}
            </>
          )}
          {action.isPending && <p>Проверяем профиль…</p>}
        </div>
      ) : (
        <div className="im-stack">
          {data.accounts.map((x) => (
            <button
              key={x.id}
              className="im-line"
              onClick={() => {
                action.reset();
                select(x.id);
              }}
            >
              <Avatar name={label(x)} url={x.avatar} />
              <span>
                <b>{label(x)}</b>
                <small>
                  {x.test ? "Тест · " : ""}
                  {!x.enabled
                    ? "Отключён"
                    : x.error ||
                      (!x.synced
                        ? "Первая синхронизация…"
                        : "Обновлено " +
                          new Date(x.synced).toLocaleString("ru"))}
                </small>
              </span>
              {x.unread > 0 && <strong>{x.unread}</strong>}
            </button>
          ))}
          <button
            className="im-primary"
            onClick={() => {
              setChoose(false);
              setAdd(true);
            }}
          >
            <Plus />
            Подключить аккаунт
          </button>
        </div>
      )}
    </section>
  );
}
function RulesForm({
  a,
  data,
  save,
  children,
  busy,
}: {
  a: Account;
  data: Summary;
  save: (v: unknown) => void;
  children: React.ReactNode;
  busy: boolean;
}) {
  const [r, set] = useState(a.settings);
  const [alias, rename] = useState(a.alias);
  return (
    <form
      className="im-stack"
      onSubmit={(e) => {
        e.preventDefault();
        save({ alias, settings: r });
      }}
    >
      <label>
        Название в CRM
        <input
          value={alias}
          maxLength={60}
          placeholder={a.name}
          onChange={(e) => rename(e.target.value)}
        />
      </label>
      <fieldset>
        <legend>Доступ сотрудников</legend>
        {data.people.map((p) => (
          <label key={p.id}>
            <input
              type="checkbox"
              checked={r.members.includes(p.id) || p.manage}
              disabled={p.manage}
              onChange={(e) =>
                set({
                  ...r,
                  members: e.target.checked
                    ? [...r.members, p.id]
                    : r.members.filter((id) => id !== p.id),
                  assignee: r.assignee === p.id ? null : r.assignee,
                })
              }
            />
            {p.name}
          </label>
        ))}
      </fieldset>
      <label>
        Ответственный
        <select
          value={r.assignee ?? ""}
          onChange={(e) => set({ ...r, assignee: +e.target.value || null })}
        >
          <option value="">Не назначен</option>
          {data.people
            .filter((p) => p.manage || r.members.includes(p.id))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
      </label>
      <label>
        Воронка
        <select
          value={r.pipeline}
          onChange={(e) =>
            set({ ...r, pipeline: e.target.value, autoDeal: false })
          }
        >
          <option>Продажа</option>
          <option>Аренда</option>
        </select>
      </label>
      <fieldset>
        <legend>При новом обращении</legend>
        {(
          [
            ["notify", "Показывать уведомления"],
            ["autoClient", "Создавать клиента"],
            ["autoDeal", "Создавать черновик продажи"],
            ["autoTask", "Ставить задачу на ответ"],
          ] as const
        ).map(([k, title]) =>
          k === "autoDeal" && r.pipeline !== "Продажа" ? null : (
            <label key={k}>
              <input
                type="checkbox"
                checked={r[k]}
                onChange={(e) => set({ ...r, [k]: e.target.checked })}
              />
              {title}
            </label>
          ),
        )}
        {(r.autoTask || r.autoDeal) && (
          <small>
            При наличии ID покупателя создадим или найдём клиента для привязки.
          </small>
        )}
      </fieldset>
      <button className="im-primary" disabled={busy}>
        Сохранить
      </button>
      {children}
    </form>
  );
}
