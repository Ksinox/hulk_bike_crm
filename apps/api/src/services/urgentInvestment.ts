type Investment = { name: string; amount: number };

// В одной закупке может быть несколько строк «Логистика». Сопоставляем
// каждую запись отдельно, начиная с наибольшей, независимо от порядка.
export function removedInvestments(saved: Investment[], next: Investment[]) {
  const name = (v: Investment) => v.name.trim().toLowerCase();
  const desc = (a: Investment, b: Investment) => b.amount - a.amount;
  const available = [...next].sort(desc);
  return [...saved].sort(desc).filter(v => {
    const i = available.findIndex(x => name(x) === name(v) && x.amount >= v.amount);
    if (i < 0) return true;
    available.splice(i, 1);
    return false;
  });
}
