import { money, pretty, type Account } from "./account";

export function PromiseStatus({
  promise,
  amountShown = false,
}: {
  promise: NonNullable<Account["promise"]>;
  amountShown?: boolean;
}) {
  const { paid, original, date, amount } = promise;
  return (
    <span className="db-promise">
      <span>
        Обещал {original ? money(original) + " " : ""}к {pretty(date)}
      </span>
      <span className="db-promise-result">
        <b data-paid={!!paid}>{paid ? "Внёс " + money(paid) : "Оплаты нет"}</b>
        {(!amountShown || paid > 0) && (
          <span className={amountShown ? "mq-full" : undefined}> · осталось {money(amount)}</span>
        )}
      </span>
    </span>
  );
}
