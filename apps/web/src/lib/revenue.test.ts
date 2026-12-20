import { expect, it } from "vitest";
import type { ApiPayment } from "./api/payments";
import { revenueFromPayments } from "./revenue";

it("учитывает только деньги, полученные в периоде, без повторного прихода с депозита", () => {
  const part = {type:"rent", paid:true, paidAt:"2026-12-19T09:00:00Z", method:"cash", amount:1000};
  const items = [part, {...part,method:"transfer",amount:2650}, {...part,method:"deposit",amount:200},
    {...part,paid:false}, {...part,excludedFromRevenue:true}, {...part,paidAt:"2026-12-19T21:00:00Z"},
  ] as ApiPayment[];
  expect(revenueFromPayments(items,new Date("2026-12-18T21:00:00Z"),new Date("2026-12-19T21:00:00Z"))).toBe(3650);
});
