import { Navigate, Route, Routes } from 'react-router';
import { AdminLayout } from '../layouts/AdminLayout';
import { AccountPage } from './AccountPage';
import { AnalyticsPage } from './AnalyticsPage';
import { AuditLogPage } from './AuditLogPage';
import { ForcedChangePasswordPage, ForgotPasswordPage, LoginPage, ResetPasswordPage } from './auth-pages';
import { CategoriesPage } from './CategoriesPage';
import { DashboardPage } from './DashboardPage';
import { HoursPage, ReservationsPage } from './HoursReservationsPages';
import { MenuItemsPage } from './MenuItemsPage';
import { OptionGroupsPage } from './OptionGroupsPage';
import { OrdersPage } from './OrdersPage';
import { CustomersPage, OffersPage, ReviewsAdminPage } from './Phase8Pages';
import { RolesPage } from './RolesPage';
import { SettingsPage } from './SettingsPage';
import { StaffPage } from './StaffPage';
import { GalleryAdminPage, HeroPage, HomeContentPage, MessagesPage, PagesContentPage } from './WebsitePages';

/** The whole admin panel, loaded as its own bundle so customers never download it. Mounted at /admin/*. */
export default function AdminApp() {
  return (
    <Routes>
      <Route path="login" element={<LoginPage />} />
      <Route path="forgot-password" element={<ForgotPasswordPage />} />
      <Route path="reset-password" element={<ResetPasswordPage />} />
      <Route path="change-password" element={<ForcedChangePasswordPage />} />
      <Route element={<AdminLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="orders" element={<OrdersPage />} />
        <Route path="reservations" element={<ReservationsPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="menu" element={<MenuItemsPage />} />
        <Route path="categories" element={<CategoriesPage />} />
        <Route path="options" element={<OptionGroupsPage />} />
        <Route path="customers" element={<CustomersPage />} />
        <Route path="offers" element={<OffersPage />} />
        <Route path="reviews" element={<ReviewsAdminPage />} />
        <Route path="messages" element={<MessagesPage />} />
        <Route path="homepage" element={<HomeContentPage />} />
        <Route path="hero" element={<HeroPage />} />
        <Route path="gallery" element={<GalleryAdminPage />} />
        <Route path="pages" element={<PagesContentPage />} />
        <Route path="hours" element={<HoursPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="staff" element={<StaffPage />} />
        <Route path="roles" element={<RolesPage />} />
        <Route path="audit-logs" element={<AuditLogPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
    </Routes>
  );
}
