import { useAppStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import DemoUserSwitcher from "./DemoUserSwitcher";
import RoleBadge from "./RoleBadge";

const NAV_ITEMS = [
  { path: "/", label: "Dashboard", testId: "nav-dashboard" },
  { path: "/transactions", label: "Transactions", testId: "nav-transactions" },
  { path: "/products", label: "Products", testId: "nav-products" },
  { path: "/reports", label: "Reports", testId: "nav-reports" },
  { path: "/history", label: "Action History", testId: "nav-history" },
];

export default function Navbar() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const currentRoute = useAppStore((s) => s.currentRoute);
  const navigate = useAppStore((s) => s.navigate);
  const openIntentBar = useAppStore((s) => s.openIntentBar);

  if (!user) return null;

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  return (
    <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur">
      <div className="max-w-6xl mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-3">
            <span className="text-lg font-semibold tracking-tight text-white">
              WebIntentOS
            </span>
            <RoleBadge role={user.role} />
          </div>

          <nav aria-label="Main navigation" className="flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const active = currentRoute === item.path;
              return (
                <button
                  key={item.path}
                  type="button"
                  data-testid={item.testId}
                  onClick={() => navigate(item.path)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? "bg-sky-500/15 text-sky-300 border border-sky-500/30"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white border border-transparent"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            data-testid="open-intent-button"
            onClick={openIntentBar}
            className="rounded-md border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-200 outline-none transition hover:bg-sky-500/20 focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            Ask intent <span className="text-sky-400">Ctrl+K</span>
          </button>
          <DemoUserSwitcher />
          <div className="text-right hidden md:block">
            <div className="text-xs font-medium text-slate-200">{user.name}</div>
            <div className="text-[11px] text-slate-400">{user.email}</div>
          </div>
          <button
            type="button"
            data-testid="logout-button"
            onClick={handleLogout}
            className="rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
