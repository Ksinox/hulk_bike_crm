import { SectionLoader } from "@/components/SectionLoader";
import {
  Crown,
  ShieldCheck,
  ShieldAlert,
  Wrench,
  User as UserIcon,
  UserCog,
  type LucideIcon,
} from "lucide-react";
import { ReleaseViewsPanel } from "@/release/ReleaseViewsPanel";
import { TABLET_MASONRY_2 } from "../tablet";
import { usePageFab } from "../fab";
import { useTabletLayout } from "@/lib/useIsMobile";
import { useMemo, useState } from "react";
import { Plus, ChevronRight } from "lucide-react";
import { useApiUsers, type ApiStaffUser } from "@/lib/api/users";
import { useMe } from "@/lib/api/auth";
import { PERMISSION_DEFS, isFullAccess } from "@/lib/permissions";
import { StaffAccountDialog } from "@/pages/staff/StaffAccountDialog";
import { StaffResetPasswordModal } from "@/pages/staff/StaffResetPasswordModal";
import { StaffPasswordRevealModal } from "@/pages/staff/StaffPasswordRevealModal";
import type { AuthRole } from "@/lib/api/auth";
import { cn } from "@/lib/utils";
import { MobileEmpty } from "../ui";

const ROLE_LABEL: Record<AuthRole, string> = {
  creator: "Создатель",
  director: "Директор",
  admin: "Администратор",
  mechanic: "Механик",
  accountant: "Бухгалтер",
};

const ROLE_ICON: Record<AuthRole, LucideIcon> = {
  creator: Crown,
  director: ShieldCheck,
  admin: ShieldAlert,
  mechanic: Wrench,
  accountant: UserIcon,
};

const AVATAR_CLS: Record<string, string> = {
  blue: "bg-blue-50 text-blue-600",
  green: "bg-green-soft text-green-ink",
  orange: "bg-orange-soft text-orange-ink",
  pink: "bg-red-soft text-red-ink",
  purple: "bg-purple-soft text-purple-ink",
};

function roleRank(r: AuthRole): number {
  return r === "creator" ? 0 : r === "director" ? 1 : r === "admin" ? 2 : r === "mechanic" ? 3 : 4;
}

export function MobileStaff() {
  const { data: users = [], isLoading } = useApiUsers();
  const { data: me } = useMe();
  // 14.09: заводить сотрудников, задавать пароль и права можно и с телефона —
  // то же окно, что на компьютере, на весь экран.
  const [addOpen, setAddOpen] = useState(false);
  /** Планшет: «Новый сотрудник» — в нижней панели справа (21.09). */
  const tabletLayout = useTabletLayout();
  usePageFab("Сотрудник", () => setAddOpen(true), !tabletLayout || addOpen);
  const [editUser, setEditUser] = useState<ApiStaffUser | null>(null);
  const [resetUser, setResetUser] = useState<ApiStaffUser | null>(null);
  const [revealed, setRevealed] = useState<{
    name: string;
    login: string;
    password: string;
    kind: "created" | "reset";
  } | null>(null);

  const [updates, setUpdates] = useState(false);
  const sorted = useMemo(
    () =>
      [...users].sort((a, b) => {
        if (a.active !== b.active) return a.active ? -1 : 1;
        return roleRank(a.role) - roleRank(b.role);
      }),
    [users],
  );

  if (isLoading) {
    return <SectionLoader label="Загружаем данные…"/>;
  }

  if (sorted.length === 0) {
    return (
      <MobileEmpty icon={<UserCog size={26} />} title="Сотрудников нет" />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label="Сотрудники" className="grid grid-cols-2 rounded-xl bg-surface-soft p-1">
        {["Команда", "Обновления"].map((text, i) => (
          <button type="button" key={text} aria-pressed={updates === !!i} onClick={() => setUpdates(!!i)}
            className="min-h-11 rounded-[10px] text-sm font-semibold text-muted aria-pressed:bg-surface aria-pressed:text-ink aria-pressed:shadow-card-sm">
            {text}
          </button>
        ))}
      </div>
      {updates ? <ReleaseViewsPanel compact /> : <>
      <div className="flex items-center justify-between pl-1">
        <h2 className="text-[16px] font-bold text-ink">Сотрудники <span className="ml-1 text-sm font-medium text-muted">{sorted.length}</span></h2>
        {!tabletLayout && <button type="button" onClick={() => setAddOpen(true)} aria-label="Новый сотрудник"
          className="flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-blue-700">
          <Plus size={17} /> Добавить
        </button>}
      </div>
      <div className={cn("flex flex-col divide-y divide-border overflow-hidden rounded-2xl bg-surface tab:gap-2 tab:divide-y-0", TABLET_MASONRY_2)}>
        {sorted.map((u) => (
          <StaffRow key={u.id} user={u} onOpen={() => setEditUser(u)} />
        ))}
      </div>

      </>}
      {addOpen && (
        <StaffAccountDialog
          user={null}
          onClose={() => setAddOpen(false)}
          onCreated={(r) =>
            setRevealed({ name: r.name, login: r.login, password: r.initialPassword, kind: "created" })
          }
        />
      )}
      {editUser && (
        <StaffAccountDialog
          user={editUser}
          isSelf={editUser.id === me?.id}
          onClose={() => setEditUser(null)}
          onResetPassword={(u) => {
            setEditUser(null);
            setResetUser(u);
          }}
        />
      )}
      {resetUser && (
        <StaffResetPasswordModal
          user={resetUser}
          onClose={() => setResetUser(null)}
          onReset={(newPassword) =>
            setRevealed({ name: resetUser.name, login: resetUser.login, password: newPassword, kind: "reset" })
          }
        />
      )}
      {revealed && <StaffPasswordRevealModal data={revealed} onClose={() => setRevealed(null)} />}
    </div>
  );
}

function StaffRow({ user, onOpen }: { user: ApiStaffUser; onOpen: () => void }) {
  const Icon = ROLE_ICON[user.role];
  const hidden = PERMISSION_DEFS.filter((d) => user.permissions && !user.permissions[d.key]).map(
    (d) => d.label,
  );
  const initials = user.name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex w-full items-center gap-3 bg-surface px-3 py-3.5 text-left active:bg-surface-soft",
        !user.active && "opacity-60",
      )}
    >
      <div
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[13px] font-bold",
          AVATAR_CLS[user.avatarColor] ?? "bg-blue-50 text-blue-600",
        )}
      >
        {initials || "?"}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[14px] font-bold text-ink">{user.name}</span>
          {!user.active && (
            <span className="shrink-0 rounded-full bg-surface-soft px-1.5 py-0.5 text-[9px] font-bold uppercase text-muted-2">
              выкл
            </span>
          )}
        </div>
        <div className="mt-0.5 truncate text-[12px] text-muted">
          {user.position || ROLE_LABEL[user.role]} · @{user.login}
        </div>
        {!isFullAccess(user.role) && hidden.length > 0 && (
          <div className="mt-1 truncate text-xs text-muted" title={hidden.join(", ")}>Ограничений · {hidden.length}</div>
        )}
      </div>
      {isFullAccess(user.role) && <Icon aria-label={ROLE_LABEL[user.role]} size={16} className="text-blue-600" />}
      <ChevronRight className="text-muted" size={16} />
    </button>
  );
}
