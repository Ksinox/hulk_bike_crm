import { DebtorWorkspace } from "./DebtorWorkspace";
import { useEffect, useState } from "react";
import { Topbar } from "@/pages/dashboard/Topbar";
import { consumePending, onNavigate } from "@/app/navigationStore";
import { DebtorCase } from "./DebtorCase";
import { DebtorPaymentScreen } from "./DebtorPaymentScreen";
import { DebtorNewWizard } from "./DebtorNewWizard";

type Sub =
  | { kind: "landing" }
  | { kind: "new" }
  | { kind: "case"; id: number }
  | { kind: "payment"; id: number; paymentN?: number };

/** `embedded` — раздел внутри мобильной оболочки: без десктопной шапки. */
export function Debtors({ embedded = false }: { embedded?: boolean } = {}) {
  const [sub, setSub] = useState<Sub>({ kind: "landing" });
  const [focus,setFocus]=useState<{id:number}|null>(null);
  function show(id:number){
    setFocus({id});
    setSub({kind:"landing"});
  }

  // Deep-link из карточки клиента: navigate({route:"debtors", debtorId}) →
  // сразу открываем нужное дело.
  useEffect(() => {
    const p = consumePending("debtors");
    if (p?.debtorId) show(p.debtorId);
    // Раздел уже открыт (напр. дело открыли из карточки аренды поверх него).
    return onNavigate((req) => {
      if (req.route === "debtors" && req.debtorId)
        show(req.debtorId);
    });
  }, []);

  let body: React.ReactNode=null;
  if (sub.kind === "new") {
    body = (
      <DebtorNewWizard
        onClose={() => setSub({ kind: "landing" })}
        onCreated={show}
      />
    );
  } else if (sub.kind === "case") {
    body = (
      <DebtorCase
        id={sub.id}
        onBack={() => setSub({ kind: "landing" })}
        onOpenPayment={(paymentN) =>
          setSub({ kind: "payment", id: sub.id, paymentN })
        }
      />
    );
  } else if (sub.kind === "payment") {
    body = (
      <DebtorPaymentScreen
        id={sub.id}
        paymentN={sub.paymentN}
        onClose={() => setSub({ kind: "case", id: sub.id })}
      />
    );
  }
  return (
    <main className="flex min-w-0 flex-1 flex-col gap-4">
      {/* `embedded` — внутри мобильной оболочки: своя шапка уже есть. */}
      {!embedded && <Topbar />}
      <div hidden={sub.kind!=="landing"}>
        <DebtorWorkspace embedded={embedded} focus={focus} onNew={()=>setSub({kind:"new"})} open={id=>setSub({kind:"case",id})}/>
      </div>
      {body}
    </main>
  );
}
