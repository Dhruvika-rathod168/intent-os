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
    <label className="flex items-center gap-2 text-xs text-slate-300">
      <span className="text-slate-400">Switch demo user:</span>
      <select
        data-testid="demo-user-switcher"
        aria-label="Switch demo user"
        value={user.role}
        disabled={isLoading}
        onChange={handleChange}
        className="rounded-md bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:opacity-50"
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
