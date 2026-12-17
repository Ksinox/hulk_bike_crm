/** Повторная печать нужна, только когда изменились условия или реквизиты. */
const terms = ["scooterId", "clientId", "manualBuyer", "price", "managerId", "scooterName", "modelName", "vin", "engineNo", "frameNumber", "mileage"] as const;
export function contractChanged(before: Record<string, unknown>, values: Record<string, unknown>) {
  return terms.some(key => values[key] !== undefined && before[key] !== values[key]);
}

export function salePaymentError(deal: {status:string; updatedAt:Date; price:number}, input: {
  expectedUpdatedAt?:string; payMethod?:string; payCash?:number;
}) {
  if (deal.status !== "contract") return "contract_required";
  if (input.expectedUpdatedAt && input.expectedUpdatedAt !== deal.updatedAt.toISOString()) return "stale_deal";
  if (input.payMethod === "mixed" && (!input.payCash || input.payCash < 1 || input.payCash >= deal.price)) return "invalid_split";
  return null;
}
