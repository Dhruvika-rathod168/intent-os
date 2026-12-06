import { type UserRole } from "../api/client";
import { DEMO_ACCOUNTS, useAuthStore } from "../store/useAuthStore";

export default function DemoUserSwitcher() {
  const user = useAuthStore((s) => s.user);
  const isLoading = useAuthStore((s) => s.isLoading);
  const switchDemoUser = useAuthStore((s) => s.switchDemoUser);

  if (!user) return null;

  const handleChange = async (event: React.ChangeEvent<HTMLSelectElement>) => {
    const nextRole = event.target.value as UserRole;
    if (nextRole !== user.role) {
      await switchDemoUser(nextRole);
    }
  };

  return (
    <label className="flex items-center gap-2 text-xs text-muted-text">
      <span className="text-muted-text">Switch demo user:</span>
      <select
        data-testid="demo-user-switcher"
        aria-label="Switch demo user"
        value={user.role}
        disabled={isLoading}
        onChange={handleChange}
        className="rounded-md bg-surface border border-border px-2.5 py-1.5 text-xs text-text focus:outline-none focus:ring-2 focus:ring-focus disabled:opacity-50"
      >
        {(Object.keys(DEMO_ACCOUNTS) as UserRole[]).map((role) => (
          <option key={role} value={role}>
            {DEMO_ACCOUNTS[role].label}
          </option>
        ))}
      </select>
    </label>
  );
}
