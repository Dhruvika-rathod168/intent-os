import { type ReactNode } from "react";
import Navbar from "./Navbar";

interface AppShellProps {
  children: ReactNode;
}

export default function AppShell({ children }: AppShellProps) {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <Navbar />
      <main className="max-w-6xl mx-auto p-6 space-y-6">{children}</main>
    </div>
  );
}
