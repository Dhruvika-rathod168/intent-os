import { type UserRole } from "../api/client";

const ROLE_STYLES: Record<UserRole, string> = {
  viewer: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  analyst: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  admin: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
};

interface RoleBadgeProps {
  role: UserRole;
}

export default function RoleBadge({ role }: RoleBadgeProps) {
  return (
    <span
      data-testid="role-badge"
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wide border ${ROLE_STYLES[role]}`}
    >
      {role}
    </span>
  );
}
