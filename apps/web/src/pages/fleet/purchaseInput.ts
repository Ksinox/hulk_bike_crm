import { parseWholeRubles } from "@/lib/wholeRubles";

export const parsePurchaseInput = (raw: string) => parseWholeRubles(raw, 100_000_000);
