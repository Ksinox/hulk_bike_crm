import { sql } from "drizzle-orm";
import { z } from "zod";
import type { db } from "../db/index.js";
import { clientResidences } from "../db/schema.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const residenceInput = z.string().trim().min(1).max(500)
  .regex(/[\p{L}\p{N}]/u).nullable().optional();

export function mayManageResidence(role: string) {
  return ["admin", "director", "creator"].includes(role);
}

export async function saveResidence(tx: Tx, clientId: number, liveAddress: string | null | undefined) {
  // Отсутствие поля сохраняет связь с исходной заявкой. Явный null отменяет старый адрес.
  if (liveAddress === undefined) return;
  await tx.insert(clientResidences).values({ clientId, liveAddress })
    .onConflictDoUpdate({
      target: clientResidences.clientId,
      set: { liveAddress, updatedAt: sql`now()` },
    });
}
