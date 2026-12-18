import { useEffect, useState } from "react";
import { ArrowUpRight, ContactRound, MessageCircle } from "lucide-react";
import { applicationApi, type RentalContacts } from "./applicationApi";

export function RentalContactsBlock() {
  const [contacts, setContacts] = useState<RentalContacts>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    applicationApi.rentalContacts().then(
      data => { if (active) setContacts(data); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [attempt]);

  if (failed) return (
    <div role="status" className="mt-6 text-sm text-slate-600">
      Не удалось загрузить контакты администратора.{" "}
      <button type="button" className="py-2 font-semibold text-emerald-700 underline"
        onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>
        Повторить
      </button>
    </div>
  );
  if (!contacts) return null;

  return <RentalContactLinks contacts={contacts}/>;
}

export function RentalContactLinks({ contacts }: { contacts: RentalContacts }) {
  const { phone, message, chatUrl } = contacts;
  const dial = phone.replace(/[^\d+]/g, "");
  const vcard = [
    "BEGIN:VCARD", "VERSION:3.0", "N:Администратор;Халк Байк;;;",
    "FN:Халк Байк — администратор", "ORG:Халк Байк",
    "TEL;TYPE=CELL:" + dial, "END:VCARD", "",
  ].join("\r\n");
  const isWhatsApp = new URL(chatUrl).hostname === "chat.whatsapp.com";

  return (
    <section aria-label="Контакты по аренде" className="mt-6 w-full rounded-2xl bg-white px-4 pt-4 text-left shadow-sm">
      <h2 className="text-sm font-semibold text-slate-700">Администратор Халк Байк</h2>
      <a href={"tel:" + dial} className="inline-flex min-h-11 items-center text-[22px] font-bold tabular-nums text-emerald-700">
        {phone}
      </a>
      <p className="whitespace-pre-line text-sm leading-5 text-slate-600 [overflow-wrap:anywhere]">{message}</p>
      <a href={"data:text/vcard;charset=utf-8," + encodeURIComponent(vcard)} download="hulk-bike.vcf"
        className="mt-3 flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-50 px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-100">
        <ContactRound size={18} aria-hidden />Сохранить контакт
      </a>
      <a href={chatUrl} target="_blank" rel="noopener noreferrer"
        className="mt-4 flex min-h-14 items-center gap-2 border-t border-slate-100 text-sm font-semibold text-emerald-700 hover:text-emerald-800">
        <MessageCircle size={18} aria-hidden />
        {isWhatsApp ? "Общий чат в WhatsApp" : "Общий чат"}
        <ArrowUpRight size={17} className="ml-auto" aria-hidden />
      </a>
    </section>
  );
}
