// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type UserRole } from "../api/client";
import { useAuthStore } from "../store/useAuthStore";
import { appStore } from "../store/useAppStore";
import DemoModePanel from "./DemoModePanel";

beforeEach(() => {
  appStore.setState({
    demoPanelOpen: false,
    demoRole: "analyst",
    demoRoleError: null,
    demoForceApiFailure: false,
    demoForceVerifyFailure: false,
    forceFallbackParser: false,
    demoStepDelayMs: 500,
    autoRun: false,
  });
  useAuthStore.setState({
    token: "demo-token",
    user: {
      id: 1,
      name: "Maya Chen",
      email: "analyst@webintentos.dev",
      role: "analyst",
      permissions: [],
    },
    isLoading: false,
    switchDemoUser: vi.fn(async () => true),
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("DemoModePanel", () => {
  it("keeps demo controls in the app store", () => {
    render(<DemoModePanel />);
    fireEvent.click(screen.getByTestId("demo-mode-toggle"));

    fireEvent.click(screen.getByTestId("demo-force-api-failure"));
    fireEvent.click(screen.getByTestId("demo-force-verify-failure"));
    fireEvent.click(screen.getByTestId("demo-auto-run"));
    fireEvent.click(screen.getByTestId("demo-force-fallback-parser"));
    fireEvent.change(screen.getByTestId("demo-step-delay"), {
      target: { value: "1500" },
    });

    expect(appStore.getState()).toMatchObject({
      demoPanelOpen: true,
      demoForceApiFailure: true,
      demoForceVerifyFailure: true,
      autoRun: true,
      forceFallbackParser: true,
      demoStepDelayMs: 1500,
    });
  });

  it("switches demo role from a single role button", async () => {
    const switchDemoUser = vi.fn(async (role: UserRole) => {
      useAuthStore.setState((state) => ({
        user: state.user ? { ...state.user, role } : null,
      }));
      return true;
    });
    useAuthStore.setState({ switchDemoUser });
    render(<DemoModePanel />);
    fireEvent.click(screen.getByTestId("demo-mode-toggle"));
    fireEvent.click(screen.getByTestId("demo-panel-role-admin"));

    expect(switchDemoUser).toHaveBeenCalledWith("admin");
  });
});
