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
    <aside className="app-sidebar">
      <header className="sidebar-brand">
        <span aria-hidden="true" className="brand-mark">W</span>
        <div className="min-w-0 flex-1">
          <div className="whitespace-nowrap text-sm font-semibold tracking-tight text-text">WebIntentOS</div>
          <div className="text-[10px] text-muted-text">Intent workspace</div>
        </div>
        <RoleBadge role={user.role} />
      </header>

      <button
        type="button"
        data-testid="ask-intent-button"
        aria-label="Ask intent, keyboard shortcut Ctrl+K"
        onClick={openIntentBar}
        className="ui-button ui-button-primary sidebar-intent-button outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        <span data-testid="open-intent-button">Ask intent</span>
        <kbd aria-hidden="true" className="text-[10px] opacity-75">Ctrl+K</kbd>
      </button>

      <nav aria-label="Main navigation" className="flex flex-col gap-1">
        {NAV_ITEMS.map((item) => {
          const active = currentRoute === item.path;
          return (
            <button
              key={item.path}
              type="button"
              data-testid={item.testId}
              aria-current={active ? "page" : undefined}
              onClick={() => navigate(item.path)}
              className="app-nav-item"
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="app-sidebar-footer">
        <DemoUserSwitcher />
        <div className="app-user-block">
          <div className="truncate text-xs font-medium text-text">{user.name}</div>
          <div className="truncate text-[10px] text-muted-text">{user.email}</div>
        </div>
        <button
          type="button"
          data-testid="logout-button"
          onClick={handleLogout}
          className="ui-button app-logout-button"
        >
          Sign out
        </button>
      </div>
    </aside>
  );
}
