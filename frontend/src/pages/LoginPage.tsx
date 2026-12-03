import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { type UserRole } from "../api/client";
import { appStore } from "../store/useAppStore";
import { DEMO_ACCOUNTS, useAuthStore } from "../store/useAuthStore";

export default function LoginPage() {
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const isLoading = useAuthStore((s) => s.isLoading);
  const error = useAuthStore((s) => s.error);
  const login = useAuthStore((s) => s.login);
  const switchDemoUser = useAuthStore((s) => s.switchDemoUser);
  const clearError = useAuthStore((s) => s.clearError);

  const [email, setEmail] = useState("analyst@webintentos.dev");
  const [password, setPassword] = useState("demo123");

  if (token && user) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await login(email, password);
    if (ok) {
      appStore.getState().navigate("/");
    }
  };

  const handleDemoSignIn = async (role: UserRole) => {
    const ok = await switchDemoUser(role);
    if (ok) {
      appStore.getState().navigate("/");
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-100 p-6">
      <div className="w-full max-w-md rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-xl space-y-6">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Sign in to WebIntentOS
          </h1>
          <p className="text-xs text-slate-400">
            Authenticate with a seeded account or pick a demo role below.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="email" className="block text-xs font-medium text-slate-300">
              Email
            </label>
            <input
              id="email"
              data-testid="login-email"
              type="email"
              required
              value={email}
              onChange={(e) => {
                clearError();
                setEmail(e.target.value);
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              placeholder="analyst@webintentos.dev"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="password" className="block text-xs font-medium text-slate-300">
              Password
            </label>
            <input
              id="password"
              data-testid="login-password"
              type="password"
              required
              value={password}
              onChange={(e) => {
                clearError();
                setPassword(e.target.value);
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              placeholder="demo123"
            />
          </div>

          <button
            type="submit"
            data-testid="login-submit"
            disabled={isLoading}
            className="w-full rounded-lg bg-sky-500 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-sky-400 transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isLoading ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <div className="border-t border-slate-800 pt-4 space-y-2.5">
          <p className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">
            Quick demo login (password: demo123)
          </p>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(DEMO_ACCOUNTS) as UserRole[]).map((role) => (
              <button
                key={role}
                type="button"
                data-testid={`demo-login-${role}`}
                disabled={isLoading}
                onClick={() => handleDemoSignIn(role)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs font-medium text-slate-200 capitalize hover:border-sky-500/60 hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
              >
                {role}
              </button>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
