import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { TooltipProvider } from "@/components/ui/tooltip";
import { InterviewPage } from "@/pages/InterviewPage";
import { LedgerPage } from "@/pages/LedgerPage";
import { MatchesPage } from "@/pages/MatchesPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { StudioPage } from "@/pages/StudioPage";
import { TrackerPage } from "@/pages/TrackerPage";

export function App() {
  return (
    <TooltipProvider delayDuration={250}>
      <BrowserRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<Navigate to="/ledger" replace />} />
            <Route path="/ledger" element={<LedgerPage />} />
            <Route path="/matches" element={<MatchesPage />} />
            <Route path="/matches/:matchId" element={<MatchesPage />} />
            <Route path="/studio" element={<StudioPage />} />
            <Route path="/studio/:resumeId" element={<StudioPage />} />
            <Route path="/interview" element={<InterviewPage />} />
            <Route path="/interview/:sessionId" element={<InterviewPage />} />
            <Route path="/tracker" element={<TrackerPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/ledger" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  );
}

export default App;
