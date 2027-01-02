export interface Deletion {
  id: number | string | null;
  part: number;
  name: string;
  sku: string;
  has_photo: boolean;
  status: "waiting" | "active" | "deleted";
  reason: string | null;
  author: string | null;
  created: string | null;
  total: number;
  balances: {id: number; name: string; quantity: number}[];
  revision: string;
  blocked: string | null;
}

export type DeletionAction = "request" | "delete" | "reject" | "restore";

export function deletionPayload(
  row: Deletion, action: DeletionAction, manager: boolean, text = "",
) {
  const direct = row.status === "active";
  const reason = text.trim();
  if (action === "request" ? manager || !direct : !manager) return null;
  if (action === "delete" && (row.blocked || (!direct && row.status !== "waiting"))) return null;
  if (action === "reject" && row.status !== "waiting") return null;
  if (action === "restore" && row.status !== "deleted") return null;
  if (direct && (!reason || reason.length > 500)) return null;
  if (!direct && (!row.id || !Number.isSafeInteger(Number(row.id)))) return null;
  return {
    action, part: Number(row.part), revision: row.revision,
    ...(direct ? {reason} : {id: Number(row.id)}),
  };
}

export function deletionEvent(action?: string) {
  if (action === "delete_part") return "Удаление товара";
  if (action === "restore_part") return "Восстановление товара";
  return undefined;
}
