import { authKeys, useMe, type AuthRole, type AuthUser } from "@/lib/api/auth";
import { queryClient } from "@/lib/queryClient";
import { getRole, useRole, type UserRole } from "@/lib/role";

/** Право задаёт учётная запись. Режим просмотра может его только сузить. */
export function canRollbackRental(role: AuthRole | undefined, view: UserRole) {
  return view === "director" && role === "director";
}

export function useCanRollbackRental() {
  const { data: user } = useMe();
  return canRollbackRental(user?.role, useRole());
}

export function rentalRollbackActor() {
  const user = queryClient.getQueryData<AuthUser | null>(authKeys.me);
  return user && canRollbackRental(user.role, getRole()) ? user.id : null;
}

export function requireRentalRollback() {
  if (rentalRollbackActor() === null) throw new Error("Откат аренды доступен только директору.");
}
