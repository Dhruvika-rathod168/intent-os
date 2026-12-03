import { useEffect } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { ProtectedRoute } from "./components";
import DemoModePanel from "./components/DemoModePanel";
import IntentCommandBar from "./components/IntentCommandBar";
import DashboardPage from "./pages/DashboardPage";
import AuditHistoryPage from "./pages/AuditHistoryPage";
import LoginPage from "./pages/LoginPage";
import ProductsPage from "./pages/ProductsPage";
import ReportsPage from "./pages/ReportsPage";
import TransactionsPage from "./pages/TransactionsPage";
import { useAppStore } from "./store/useAppStore";
import { useAuthStore } from "./store/useAuthStore";

function RouterSync() {
  const location = useLocation();
  const routerNavigate = useNavigate();
  const setRouterNavigate = useAppStore((s) => s.setRouterNavigate);
  const syncRoute = useAppStore((s) => s.syncRoute);

  useEffect(() => {
    setRouterNavigate((path) => routerNavigate(path));
    return () => setRouterNavigate(null);
  }, [routerNavigate, setRouterNavigate]);

  useEffect(() => {
    syncRoute(location.pathname);
  }, [location.pathname, syncRoute]);

  return null;
}

export default function App() {
  const hydrate = useAuthStore((s) => s.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  return (
    <>
      <RouterSync />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <DashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/transactions"
          element={
            <ProtectedRoute>
              <TransactionsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/products"
          element={
            <ProtectedRoute>
              <ProductsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/reports"
          element={
            <ProtectedRoute>
              <ReportsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/history"
          element={
            <ProtectedRoute>
              <AuditHistoryPage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <IntentCommandBar />
      <DemoModePanel />
    </>
  );
}
