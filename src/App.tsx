import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppUIProvider } from "./hooks/useAppUI";
import { AuthProvider, useAuth } from "./hooks/useAuth";
import { AttendancePage } from "./ui/AttendancePage";
import { HistoryPage } from "./ui/HistoryPage";
import { HomePage, SubjectDetailPage } from "./ui/HomePage";
import { Layout } from "./ui/Layout";
import { LoginPage } from "./ui/LoginPage";
import { ReviewPage } from "./ui/ReviewPage";
import { SettingsPage } from "./ui/SettingsPage";
import { SubjectsPage } from "./ui/SubjectsPage";
import { TimetableImportPage } from "./ui/TimetableImportPage";
import { TimetablePage } from "./ui/TimetablePage";

function AppRoutes() {
  const { loading } = useAuth();
  if (loading) {
    return (
      <main className="mx-auto grid max-w-5xl gap-4 p-4" aria-busy="true" aria-label="Loading">
        <div className="skeleton h-12" />
        <div className="skeleton h-52" />
        <div className="skeleton h-32" />
      </main>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/attendance" element={<AttendancePage />} />
        <Route path="/review" element={<ReviewPage />} />
        <Route path="/timetable" element={<TimetablePage />} />
        <Route path="/timetable/import" element={<TimetableImportPage />} />
        <Route path="/subjects" element={<SubjectsPage />} />
        <Route path="/subjects/:subjectId" element={<SubjectDetailPage />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppUIProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </AppUIProvider>
    </BrowserRouter>
  );
}
