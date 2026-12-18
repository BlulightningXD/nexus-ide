import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuthStore } from './store/auth';
import { LandingPage } from './pages/LandingPage';
import { AuthCallbackPage, ForgotPasswordPage, LoginPage, SignupPage } from './pages/AuthPages';
import { DashboardPage } from './pages/DashboardPage';
import { WorkspaceIdePage } from './pages/WorkspaceIdePage';
import {
  AiSettingsPage,
  AppearanceSettingsPage,
  BillingSettingsPage,
  ConnectionsSettingsPage,
  ProfileSettingsPage,
  SettingsLayout,
} from './pages/SettingsPages';
import {
  ProjectActivityPage,
  ProjectHistoryPage,
  ProjectMembersPage,
  ProjectSettingsPage,
  ProjectSubLayout,
} from './pages/ProjectSubPages';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuthStore();
  if (loading) {
    return (
      <div className="h-screen bg-nx-bg text-nx-muted flex items-center justify-center text-xs font-mono">
        Authenticating NEXUS session...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export function App() {
  const init = useAuthStore((s) => s.init);
  useEffect(() => {
    void init();
  }, [init]);

  return (
    <BrowserRouter>
      <Routes>
        {/* Public Routes */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />

        {/* Protected Application Routes */}
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <DashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/workspace/:projectId"
          element={
            <ProtectedRoute>
              <WorkspaceIdePage />
            </ProtectedRoute>
          }
        />

        {/* Project Management Sub-Routes */}
        <Route
          path="/workspace/:projectId"
          element={
            <ProtectedRoute>
              <ProjectSubLayout />
            </ProtectedRoute>
          }
        >
          <Route path="settings" element={<ProjectSettingsPage />} />
          <Route path="members" element={<ProjectMembersPage />} />
          <Route path="activity" element={<ProjectActivityPage />} />
          <Route path="history" element={<ProjectHistoryPage />} />
        </Route>

        {/* User Settings Routes */}
        <Route
          path="/settings"
          element={
            <ProtectedRoute>
              <SettingsLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="/settings/profile" replace />} />
          <Route path="profile" element={<ProfileSettingsPage />} />
          <Route path="ai" element={<AiSettingsPage />} />
          <Route path="appearance" element={<AppearanceSettingsPage />} />
          <Route path="billing" element={<BillingSettingsPage />} />
          <Route path="connections" element={<ConnectionsSettingsPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
