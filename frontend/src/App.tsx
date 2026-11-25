import { Navigate, Route, Routes } from 'react-router';
import { AccountPage } from './admin/AccountPage';
import { AuditLogPage } from './admin/AuditLogPage';
import { ForcedChangePasswordPage, ForgotPasswordPage, LoginPage, ResetPasswordPage } from './admin/auth-pages';
import { DashboardPage } from './admin/DashboardPage';
import { RolesPage } from './admin/RolesPage';
import { StaffPage } from './admin/StaffPage';
import { AdminLayout } from './layouts/AdminLayout';

export function App() {
  return (
    <Routes>
      {/* Public site routes arrive in Phase 4/5 (port of original-ui). */}
      <Route path="/" element={<Navigate to="/admin" replace />} />

      <Route path="/admin/login" element={<LoginPage />} />
      <Route path="/admin/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/admin/reset-password" element={<ResetPasswordPage />} />
      <Route path="/admin/change-password" element={<ForcedChangePasswordPage />} />
      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="staff" element={<StaffPage />} />
        <Route path="roles" element={<RolesPage />} />
        <Route path="audit-logs" element={<AuditLogPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
