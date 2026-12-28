import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LedgerPage } from "@/pages/LedgerPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { StudioPlaceholderPage } from "@/pages/StudioPlaceholderPage";

export function App() {
  return (
    <TooltipProvider delayDuration={250}>
      <BrowserRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<Navigate to="/ledger" replace />} />
            <Route path="/ledger" element={<LedgerPage />} />
            <Route path="/studio" element={<StudioPlaceholderPage />} />
            <Route path="/studio/:resumeId" element={<StudioPlaceholderPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/ledger" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  );
}

export default App;
