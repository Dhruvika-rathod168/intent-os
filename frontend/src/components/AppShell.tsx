import { type ReactNode } from "react";
import Navbar from "./Navbar";

interface AppShellProps {
  children: ReactNode;
}

export default function AppShell({ children }: AppShellProps) {
  return (
    <div className="app-shell text-text">
      <Navbar />
      <main className="app-main space-y-5 sm:space-y-6">
        {children}
      </main>
    </div>
  );
}
