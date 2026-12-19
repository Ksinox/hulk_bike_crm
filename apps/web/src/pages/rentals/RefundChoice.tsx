import { createRoot } from "react-dom/client";
import { Banknote, Wallet, X } from "lucide-react";

type Destination = "cash" | "deposit";

// Явное решение оператора до отправки денег. Escape и закрытие отменяют операцию.
export function askRefund(amount: number, offset = 0, swap = false) {
  const format = (n: number) => n.toLocaleString("ru-RU") + " ₽";
  const dialog = document.createElement("dialog");
  dialog.dataset.refundChoice = "";
  dialog.setAttribute("aria-label", "Остаток в пользу клиента");
  dialog.className = "m-auto w-[min(94vw,410px)] rounded-3xl bg-surface p-5 text-ink shadow-2xl backdrop:bg-slate-950/40";
  document.body.append(dialog);
  const root = createRoot(dialog);
  return new Promise<Destination | null>(resolve => {
    const close = (to: Destination | null) => {
      dialog.close();
      root.unmount();
      dialog.remove();
      resolve(to);
    };
    dialog.oncancel = e => { e.preventDefault(); close(null); };
    dialog.onkeydown = e => { e.stopPropagation(); };
    const option = (to: Destination, label: string, hint: string) => (
      <button type="button" onClick={()=>close(to)}
        className="mt-2 flex w-full items-center gap-3 rounded-2xl border border-border p-3 text-left hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-600">
        <span className="rounded-xl bg-blue-50 p-2 text-blue-700">
          {to === "cash" ? <Banknote size={22}/> : <Wallet size={22}/>}
        </span>
        <span className="flex-1"><strong className="block text-[15px]">{label}</strong>
          <span className="block text-[13px] text-muted">{hint}</span></span>
      </button>
    );
    root.render(<>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{swap ? "Разница при замене" : "Сдача клиенту"}</h2>
        <button type="button" aria-label="Назад к расчёту" onClick={()=>close(null)}
          className="grid size-10 place-items-center rounded-full bg-surface-soft"><X size={18}/></button>
      </div>
      {offset > 0 && <p className="text-sm text-muted">Зачтено за прошлую замену · {format(offset)}</p>}
      <p className="mb-4 text-3xl font-bold tabular-nums">{format(amount)}</p>
      {option("cash","Выдать клиенту",swap ? "Провести возврат наличными" : "Принять только сумму по расчёту")}
      {option("deposit","На депозит","Оставить в счёт будущих оплат")}
    </>);
    dialog.showModal();
  });
}
