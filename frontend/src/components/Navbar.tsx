import { useNavigate } from "react-router-dom";
import { useAuthStore } from "../store/useAuthStore";
import DemoUserSwitcher from "./DemoUserSwitcher";
import RoleBadge from "./RoleBadge";

export default function Navbar() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  if (!user) return null;

  const handleLogout = () => {
    logout();
    navigate("/login", { replace: true });
  };

  return (
    <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur">
      <div className="max-w-6xl mx-auto px-6 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="text-lg font-semibold tracking-tight text-white">
            WebIntentOS
          </span>
          <RoleBadge role={user.role} />
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <DemoUserSwitcher />
          <div className="text-right hidden sm:block">
            <div className="text-xs font-medium text-slate-200">{user.name}</div>
            <div className="text-[11px] text-slate-400">{user.email}</div>
          </div>
          <button
            type="button"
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
