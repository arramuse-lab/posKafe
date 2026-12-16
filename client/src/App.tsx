import React, { useEffect, useMemo, useState } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import { AppRoute, AppShell, NAV_ITEMS } from "./components/AppShell";
import { LoadingState } from "./components/UiPrimitives";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { PosPage } from "./pages/PosPage";
import { TablesPage } from "./pages/TablesPage";
import { TransactionsPage } from "./pages/TransactionsPage";
import { KitchenPage } from "./pages/KitchenPage";
import { InventoryPage } from "./pages/InventoryPage";
import { FinancePage } from "./pages/FinancePage";
import { CatalogRecipesPage } from "./pages/CatalogRecipesPage";
import { ApprovalsAuditPage } from "./pages/ApprovalsAuditPage";
import { AdminSettingsPage } from "./pages/AdminSettingsPage";

const AuthenticatedApp: React.FC = () => {
  const { user, loading, canAny } = useAuth();

  const defaultRoute = useMemo<AppRoute>(() => {
    if (!user) return "pos";
    if (user.roles.includes("KITCHEN") && !user.roles.includes("OWNER") && !user.roles.includes("MANAGER")) {
      return "kitchen";
    }
    const firstAllowed = NAV_ITEMS.find((n) => canAny(n.anyPerms));
    return firstAllowed?.id ?? "pos";
  }, [user, canAny]);

  const [route, setRoute] = useState<AppRoute | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [financeInitialTab, setFinanceInitialTab] = useState<string | undefined>(undefined);
  const [invInitialTab, setInvInitialTab] = useState<string | undefined>(undefined);

  useEffect(() => {
    setRoute(null);
    setSelectedOrderId(null);
    setFinanceInitialTab(undefined);
    setInvInitialTab(undefined);
  }, [user?.id]);

  if (loading) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-6">
        <LoadingState label="Memuat sesi Omon Omon POS..." />
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const isRouteAllowed =
    route !== null && Boolean(NAV_ITEMS.find((n) => n.id === route && canAny(n.anyPerms)));
  const activeRoute: AppRoute = isRouteAllowed ? route : defaultRoute;

  const navigate = (nextRoute: AppRoute, subContext?: string) => {
    if (nextRoute === "finance" && subContext) setFinanceInitialTab(subContext);
    if (nextRoute === "inventory" && subContext) setInvInitialTab(subContext);
    setRoute(nextRoute);
  };

  return (
    <AppShell activeRoute={activeRoute} onNavigate={(r) => navigate(r)}>
      {activeRoute === "dashboard" && <DashboardPage onNavigate={navigate} />}
      {activeRoute === "pos" && <PosPage initialOrderId={selectedOrderId} />}
      {activeRoute === "tables" && (
        <TablesPage
          onOpenOrderInPos={(orderId) => {
            setSelectedOrderId(orderId);
            setRoute("pos");
          }}
        />
      )}
      {activeRoute === "transactions" && (
        <TransactionsPage
          onOpenOrderInPos={(orderId) => {
            setSelectedOrderId(orderId);
            setRoute("pos");
          }}
        />
      )}
      {activeRoute === "kitchen" && <KitchenPage />}
      {activeRoute === "inventory" && (
        <InventoryPage
          initialTab={invInitialTab}
          onDrilldownJournal={() => navigate("finance", "journals")}
        />
      )}
      {activeRoute === "finance" && (
        <FinancePage
          key={financeInitialTab || "default"}
          initialTab={financeInitialTab}
          onDrilldownInventory={() => navigate("inventory", "movements")}
        />
      )}
      {activeRoute === "catalog" && <CatalogRecipesPage />}
      {activeRoute === "approvals" && <ApprovalsAuditPage />}
      {activeRoute === "settings" && <AdminSettingsPage />}
    </AppShell>
  );
};

export const App: React.FC = () => (
  <ThemeProvider>
    <AuthProvider>
      <AuthenticatedApp />
    </AuthProvider>
  </ThemeProvider>
);

export default App;
