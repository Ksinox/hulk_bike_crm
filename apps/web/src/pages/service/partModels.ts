/**
 * Модели для фильтра прайса запчастей: по каким словам в названии позиции
 * понять, что она подходит. «Все модели» подходят всегда.
 */
export const PART_MODELS: { id: string; label: string; words: string[]; guess: RegExp }[] = [
  { id: "gear", label: "Gear", words: ["gear"], guess: /gear/i },
  { id: "ay01", label: "Jog AY01", words: ["ay01"], guess: /ay01/i },
  { id: "jog", label: "Jog, Vino", words: ["jog 4t", "jog,", "jog (", "vino"], guess: /jog|vino|джог|вино/i },
  { id: "dio", label: "Dio", words: ["dio"], guess: /dio|дио/i },
  { id: "tank", label: "Tank, GY6 150", words: ["tank", "gy6", "китайские 1"], guess: /tank|танк|gy6|150|китай/i },
  { id: "ev", label: "Электро", words: ["электро"], guess: /aima|электр|u-5|u-2/i },
];

export function fitsModel(name: string, modelId: string | null): boolean {
  if (!modelId) return true;
  const m = PART_MODELS.find((x) => x.id === modelId);
  if (!m) return true;
  const n = name.toLowerCase();
  if (n.includes("все модели")) return true;
  return m.words.some((w) => n.includes(w));
}

/** Модель из поля «Техника» ремонта: «Yamaha Gear 4T» → Gear. */
export function guessPartModel(vehicle?: string | null): string | null {
  if (!vehicle) return null;
  return PART_MODELS.find((m) => m.guess.test(vehicle))?.id ?? null;
}
