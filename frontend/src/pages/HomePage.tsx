import { Navbar, RoleBadge } from "../components";
import { useAuthStore } from "../store/useAuthStore";

export default function HomePage() {
  const user = useAuthStore((s) => s.user);
  const error = useAuthStore((s) => s.error);

  if (!user) return null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <Navbar />
      <main className="max-w-6xl mx-auto p-6 space-y-6">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        <section className="rounded-xl border border-slate-800 bg-slate-900 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-white">
                Welcome, {user.name}
              </h1>
              <p className="text-sm text-slate-400">
                Signed in as {user.email}. Use the demo switcher above to test role permissions.
              </p>
            </div>
            <RoleBadge role={user.role} />
          </div>

          <div className="space-y-2">
            <h2 className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Granted Permissions ({user.permissions.length})
            </h2>
            <div className="flex flex-wrap gap-2">
              {user.permissions.map((permission) => (
                <span
                  key={permission}
                  className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs text-slate-200"
                >
                  {permission}
                </span>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
