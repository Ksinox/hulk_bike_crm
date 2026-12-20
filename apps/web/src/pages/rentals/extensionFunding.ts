// При продлении старые начисления не должны забирать деньги за новый срок.
// Сдвиг срока при непогашенных днях, наоборот, скрыл бы часть просрочки.
export function extensionShortfall(period: number, daysDue: number, payingDebt: number, available: number) {
  if (period <= 0) return 0;
  return Math.max(0, period + Math.max(daysDue, payingDebt) - available, daysDue - payingDebt);
}

export function limitPriorCharges<T extends {cap:number}>(slots: T[], payingDebt: number): T[] {
  let left = Math.max(0, payingDebt);
  return slots.map(slot => {
    const cap = Math.min(left, Math.max(0, slot.cap));
    left -= cap;
    return { ...slot, cap };
  });
}
