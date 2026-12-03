import { useEffect } from "react";
import { type UserRole } from "../api/client";
import { DEMO_ACCOUNTS, useAuthStore } from "../store/useAuthStore";
import { useAppStore } from "../store/useAppStore";

const ROLES: UserRole[] = ["viewer", "analyst", "admin"];
const PANEL_CONTROL =
  "rounded-md border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200 outline-none transition hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-50";

export default function DemoModePanel() {
  const user = useAuthStore((state) => state.user);
  const isLoading = useAuthStore((state) => state.isLoading);
  const switchDemoUser = useAuthStore((state) => state.switchDemoUser);

  const open = useAppStore((state) => state.demoPanelOpen);
  const role = useAppStore((state) => state.demoRole);
  const roleError = useAppStore((state) => state.demoRoleError);
  const forceApiFailure = useAppStore((state) => state.demoForceApiFailure);
  const forceVerifyFailure = useAppStore((state) => state.demoForceVerifyFailure);
  const forceFallback = useAppStore((state) => state.forceFallbackParser);
  const stepDelayMs = useAppStore((state) => state.demoStepDelayMs);
  const autoRun = useAppStore((state) => state.autoRun);
  const resetLoading = useAppStore((state) => state.demoResetLoading);
  const resetError = useAppStore((state) => state.demoResetError);
  const resetSuccess = useAppStore((state) => state.demoResetSuccess);

  const setOpen = useAppStore((state) => state.setDemoPanelOpen);
  const setDemoRole = useAppStore((state) => state.setDemoRole);
  const setRoleError = useAppStore((state) => state.setDemoRoleError);
  const setForceApiFailure = useAppStore((state) => state.setDemoForceApiFailure);
  const setForceVerifyFailure = useAppStore(
    (state) => state.setDemoForceVerifyFailure
  );
  const setForceFallback = useAppStore((state) => state.setForceFallbackParser);
  const setStepDelay = useAppStore((state) => state.setDemoStepDelayMs);
  const setAutoRun = useAppStore((state) => state.setAutoRun);
  const resetDemoData = useAppStore((state) => state.resetDemoData);

  useEffect(() => {
    if (user && role !== user.role) setDemoRole(user.role);
  }, [role, setDemoRole, user]);

  if (!user) return null;

  const chooseRole = async (nextRole: UserRole) => {
    setRoleError(null);
    if (nextRole === user.role) return;
    const success = await switchDemoUser(nextRole);
    if (success) setDemoRole(nextRole);
    else setRoleError("Unable to switch demo role. Please try again.");
  };

  return (
    <div className="fixed bottom-4 left-4 z-40">
      {open && (
        <section
          id="demo-mode-controls"
          aria-label="Demo Mode controls"
          data-testid="demo-mode-panel"
          className="mb-3 max-h-[min(70vh,38rem)] w-[min(23rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-slate-700 bg-slate-950/95 p-4 text-slate-100 shadow-2xl shadow-black/50 backdrop-blur"
        >
          <header className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Demo Mode</h2>
              <p className="mt-1 text-[11px] text-slate-400">
                Configure role and workflow behavior for this session.
              </p>
            </div>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] capitalize text-emerald-200">
              {user.role}
            </span>
          </header>

          <section aria-label="Demo role" className="space-y-2">
            <h3 className="text-xs font-medium text-slate-300">Switch demo role</h3>
            <div className="grid grid-cols-3 gap-2">
              {ROLES.map((nextRole) => (
                <button
                  key={nextRole}
                  type="button"
                  data-testid={`demo-panel-role-${nextRole}`}
                  aria-pressed={user.role === nextRole}
                  disabled={isLoading}
                  onClick={() => void chooseRole(nextRole)}
                  className={`${PANEL_CONTROL} capitalize ${
                    user.role === nextRole
                      ? "border-sky-500/60 bg-sky-500/10 text-sky-200"
                      : ""
                  }`}
                >
                  {nextRole}
                </button>
              ))}
            </div>
            {roleError && <p role="alert" className="text-xs text-rose-300">{roleError}</p>}
          </section>

          <div className="my-4 border-t border-slate-800" />

          <div className="space-y-3">
            <label className="flex items-center justify-between gap-3 text-xs text-slate-300">
              <span>Force API failure</span>
              <input
                type="checkbox"
                data-testid="demo-force-api-failure"
                checked={forceApiFailure}
                onChange={(event) => setForceApiFailure(event.target.checked)}
                className="h-4 w-4 accent-sky-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-xs text-slate-300">
              <span>Force verification failure</span>
              <input
                type="checkbox"
                data-testid="demo-force-verify-failure"
                checked={forceVerifyFailure}
                onChange={(event) => setForceVerifyFailure(event.target.checked)}
                className="h-4 w-4 accent-sky-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-xs text-slate-300">
              <span>Auto-run permitted plans</span>
              <input
                type="checkbox"
                data-testid="demo-auto-run"
                checked={autoRun}
                onChange={(event) => setAutoRun(event.target.checked)}
                className="h-4 w-4 accent-sky-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-xs text-slate-300">
              <span>Force fallback parser</span>
              <input
                type="checkbox"
                data-testid="demo-force-fallback-parser"
                checked={forceFallback}
                onChange={(event) => setForceFallback(event.target.checked)}
                className="h-4 w-4 accent-sky-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
              />
            </label>
          </div>

          <label className="mt-4 block space-y-2 text-xs text-slate-300">
            <span className="flex items-center justify-between gap-2">
              <span>Slow-motion step delay</span>
              <output data-testid="demo-step-delay-value">{stepDelayMs} ms</output>
            </span>
            <input
              type="range"
              data-testid="demo-step-delay"
              aria-label="Slow-motion step delay"
              min={0}
              max={1500}
              step={100}
              value={stepDelayMs}
              onChange={(event) => setStepDelay(Number(event.target.value))}
              className="w-full accent-sky-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
            />
            <span className="flex justify-between text-[10px] text-slate-500">
              <span>0 ms</span>
              <span>1500 ms</span>
            </span>
          </label>

          <div className="mt-4 border-t border-slate-800 pt-4">
            <button
              type="button"
              data-testid="demo-reset-data"
              disabled={user.role !== "admin" || resetLoading}
              title={
                user.role === "admin"
                  ? "Reseed the demo database"
                  : "Switch to the admin role to reset demo data"
              }
              onClick={() => void resetDemoData()}
              className="w-full rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-200 outline-none transition hover:bg-rose-500/20 focus-visible:ring-2 focus-visible:ring-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {resetLoading ? "Resetting demo data..." : "Reset demo data"}
            </button>
            {user.role !== "admin" && (
              <p className="mt-2 text-[11px] text-slate-500">
                Admin role required to reset demo data.
              </p>
            )}
            {resetError && (
              <p role="alert" data-testid="demo-reset-error" className="mt-2 text-xs text-rose-300">
                {resetError}
              </p>
            )}
            {resetSuccess && (
              <p role="status" data-testid="demo-reset-success" className="mt-2 text-xs text-emerald-300">
                {resetSuccess}
              </p>
            )}
          </div>

          <span className="sr-only">
            Current demo account: {DEMO_ACCOUNTS[user.role].email}
          </span>
        </section>
      )}
      <button
        type="button"
        data-testid="demo-mode-toggle"
        aria-expanded={open}
        aria-controls={open ? "demo-mode-controls" : undefined}
        onClick={() => setOpen(!open)}
        className="rounded-full border border-slate-600 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-100 shadow-lg outline-none transition hover:border-sky-500/60 hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-sky-400"
      >
        {open ? "Close Demo Mode" : "Demo Mode"}
      </button>
    </div>
  );
}
