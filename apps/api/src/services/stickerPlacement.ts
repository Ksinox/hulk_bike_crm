import { z } from "zod";

// Доли выбранной области сохраняют привязку при смене ширины карточки.
export const placement = z.object({
  anchor: z.enum(["photo","profile","rental","funds","history","card"]),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
}).strict();

export const moveSticker = z.object({
  clientId: z.number().int().positive(),
  placement: placement.nullable(),
}).strict();
