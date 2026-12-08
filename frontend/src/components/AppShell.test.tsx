// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BrowserRouter } from "react-router-dom";
import type { TransactionItem } from "../api/client";
import { appStore } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import AppShell from "./AppShell";
import IntentCommandBar from "./IntentCommandBar";

const failedTransaction: TransactionItem = {
  id: 42,
  customer: "Northstar Logistics",
  merchant: "Stripe",
  amount: 2499,
  currency: "USD",
  status: "failed",
  failure_code: "GATEWAY_TIMEOUT",
  created_at: "2026-12-02T10:00:00Z",
  product_id: 1,
};

function renderShell() {
  return render(
    <BrowserRouter>
      <AppShell>
        <h1>Dashboard</h1>
      </AppShell>
      <IntentCommandBar />
    </BrowserRouter>
  );
}

beforeEach(() => {
  appStore.setState({
    currentRoute: "/",
    dashboardTransactions: [failedTransaction],
    intentBarOpen: false,
    utterance: "",
    phase: "idle",
    clarification: null,
  });
  useAuthStore.setState({
    token: "app-shell-test-token",
    user: {
      id: 4,
      name: "Test Analyst",
      email: "analyst@example.com",
      role: "analyst",
      permissions: ["view_transactions"],
    },
  });
});

afterEach(cleanup);

describe("app shell intent entry points", () => {
  it("opens from the sidebar and the search-style input, restoring focus without reopening", async () => {
    renderShell();

    fireEvent.click(screen.getByTestId("ask-intent-button"));
    const intentInput = await screen.findByTestId("intent-input");
    expect(document.activeElement).toBe(intentInput);

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    const entryInput = screen.getByTestId("intent-entry-input");
    await waitFor(() => {
      expect(appStore.getState().intentBarOpen).toBe(false);
      expect(document.activeElement).toBe(entryInput);
    });

    fireEvent.keyDown(entryInput, { key: "Enter" });
    expect(await screen.findByTestId("intent-input")).not.toBeNull();
    expect(appStore.getState().intentBarOpen).toBe(true);
  });

  it("opens a real-data example prefilled without submitting it", async () => {
    renderShell();

    const failedPaymentExample = screen.getByRole("button", {
      name: "Start intent: Find why payment #42 failed",
    });
    fireEvent.click(failedPaymentExample);

    const intentInput =
      await screen.findByTestId<HTMLInputElement>("intent-input");
    expect(intentInput.value).toBe("Find why payment #42 failed");
    expect(appStore.getState().phase).toBe("idle");
    expect(appStore.getState().workflow).toHaveLength(0);
  });

  it("opens when the entry field receives keyboard focus", async () => {
    renderShell();
    const entryInput = screen.getByTestId("intent-entry-input");

    act(() => entryInput.focus());

    expect(await screen.findByTestId("intent-input")).not.toBeNull();
    expect(appStore.getState().intentBarOpen).toBe(true);
  });
});
