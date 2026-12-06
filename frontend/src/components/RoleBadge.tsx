import { type UserRole } from "../api/client";

interface RoleBadgeProps {
  role: UserRole;
}

export default function RoleBadge({ role }: RoleBadgeProps) {
  return (
    <span
      data-testid="role-badge"
      className={`ui-badge ui-badge-${role} px-2.5 py-0.5 text-xs uppercase tracking-wide`}
    >
      {role}
    </span>
  );
}
