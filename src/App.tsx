import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./hooks/useAuth";
import { Layout } from "./ui/Layout";
import { LoginPage } from "./ui/LoginPage";
import { HomePage } from "./ui/HomePage";
import { ReviewPage } from "./ui/ReviewPage";
import { TimetablePage } from "./ui/TimetablePage";
import { TimetableImportPage } from "./ui/TimetableImportPage";
import { SubjectsPage } from "./ui/SubjectsPage";
import { SettingsPage } from "./ui/SettingsPage";

function AppRoutes() {
  const { loading } = useAuth();
  if (loading) {
    return (
      <main className="mx-auto max-w-2xl p-6 text-sm text-slate-600">
        Loading local database...
      </main>
    );
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/review" element={<ReviewPage />} />
        <Route path="/timetable" element={<TimetablePage />} />
        <Route path="/timetable/import" element={<TimetableImportPage />} />
        <Route path="/subjects" element={<SubjectsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
