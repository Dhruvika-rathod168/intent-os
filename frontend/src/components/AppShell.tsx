import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import Navbar from "./Navbar";
import { useAppStore } from "../store/useAppStore";

interface AppShellProps {
  children: ReactNode;
}

export default function AppShell({ children }: AppShellProps) {
  const currentRoute = useAppStore((state) => state.currentRoute);
  const dashboardTransactions = useAppStore(
    (state) => state.dashboardTransactions
  );
  const intentBarOpen = useAppStore((state) => state.intentBarOpen);
  const openIntentBar = useAppStore((state) => state.openIntentBar);
  const setUtterance = useAppStore((state) => state.setUtterance);
  const entryInputRef = useRef<HTMLInputElement>(null);
  const wasIntentBarOpen = useRef(intentBarOpen);
  const restoringFocus = useRef(false);

  const failedTransaction = dashboardTransactions.find(
    (transaction) => transaction.status === "failed"
  );
  const exampleIntents = [
    failedTransaction
      ? `Find why payment #${failedTransaction.id} failed`
      : "Find why a payment failed",
    "Compare the top 3 rated products",
    "Export last month's report",
  ];

  useEffect(() => {
    if (wasIntentBarOpen.current && !intentBarOpen) {
      restoringFocus.current = true;
      entryInputRef.current?.focus();
    }
    wasIntentBarOpen.current = intentBarOpen;
  }, [intentBarOpen]);

  const handleEntryFocus = () => {
    if (restoringFocus.current) {
      restoringFocus.current = false;
      return;
    }
    openIntentBar();
  };

  const handleEntryKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      openIntentBar();
    }
  };

  const selectExample = (example: string) => {
    setUtterance(example);
    openIntentBar();
  };

  return (
    <div className="app-shell text-text">
      <Navbar />
      <main className="app-main space-y-5 sm:space-y-6">
        <section className="app-intent-entry" aria-label="Start with an intent">
          <div className="app-intent-entry-field">
            <input
              ref={entryInputRef}
              type="search"
              readOnly
              data-testid="intent-entry-input"
              aria-label="Open the intent bar"
              aria-keyshortcuts="Control+K Meta+K"
              placeholder="Tell me your goal, e.g. Find why this payment failed"
              onFocus={handleEntryFocus}
              onClick={openIntentBar}
              onKeyDown={handleEntryKeyDown}
              className="app-intent-entry-input"
            />
            <kbd aria-hidden="true" className="app-intent-entry-shortcut">
              Ctrl+K
            </kbd>
          </div>
          {currentRoute === "/" && (
            <div className="app-intent-examples" aria-label="Example intents">
              {exampleIntents.map((example) => (
                <button
                  key={example}
                  type="button"
                  data-testid="intent-chip"
                  aria-label={`Start intent: ${example}`}
                  onClick={() => selectExample(example)}
                  className="app-intent-example outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  {example}
                </button>
              ))}
            </div>
          )}
        </section>
        {children}
      </main>
    </div>
  );
}
