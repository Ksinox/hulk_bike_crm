import { authKeys, type AuthRole, type AuthUser } from "@/lib/api/auth";
import { queryClient } from "@/lib/queryClient";
import { getRole, type UserRole } from "@/lib/role";

/** Право задаёт учётная запись. Режим просмотра может его только сузить. */
export function canRollbackRental(role: AuthRole | undefined, view: UserRole) {
  return view === "director" && role === "director";
}

export function rentalRollbackActor() {
  const user = queryClient.getQueryData<AuthUser | null>(authKeys.me);
  return user && canRollbackRental(user.role, getRole()) ? user.id : null;
}

export function requireRentalRollback() {
  if (rentalRollbackActor() === null) throw new Error("Откат аренды доступен только директору.");
}

export function quickUndoActor() {
  const user=queryClient.getQueryData<AuthUser|null>(authKeys.me);
  return user?.role==="admin" ? user.id : rentalRollbackActor();
}
