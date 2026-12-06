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
    <main className="login-screen min-h-screen flex items-center justify-center text-text p-6">
      <div className="ui-card login-panel w-full max-w-md p-7 space-y-6">
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="brand-mark">W</span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-accent-text">
                WebIntentOS
              </p>
              <p className="text-[10px] text-muted-text">Intent operations console</p>
            </div>
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-text">
              Sign in to your workspace
            </h1>
            <p className="text-xs leading-5 text-muted-text">
              Authenticate with a seeded account or choose a demo role below.
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-danger bg-danger-soft px-3 py-2 text-xs text-danger-text"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="email" className="block text-xs font-medium text-muted-text">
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
              className="ui-control w-full px-3 py-2.5 text-sm"
              placeholder="analyst@webintentos.dev"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="password" className="block text-xs font-medium text-muted-text">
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
              className="ui-control w-full px-3 py-2.5 text-sm"
              placeholder="demo123"
            />
          </div>

          <button
            type="submit"
            data-testid="login-submit"
            disabled={isLoading}
            className="ui-button ui-button-primary w-full rounded-lg px-4 py-2.5 text-sm disabled:opacity-50"
          >
            {isLoading ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <div className="border-t border-border pt-4 space-y-2.5">
          <p className="text-[11px] uppercase tracking-wider text-muted-text font-medium">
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
                className="ui-button px-2.5 py-2 text-xs capitalize disabled:opacity-50"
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
