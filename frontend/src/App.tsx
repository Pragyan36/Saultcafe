import { Navigate, Route, Routes } from 'react-router';
import { AccountPage } from './admin/AccountPage';
import { AuditLogPage } from './admin/AuditLogPage';
import { ForcedChangePasswordPage, ForgotPasswordPage, LoginPage, ResetPasswordPage } from './admin/auth-pages';
import { DashboardPage } from './admin/DashboardPage';
import { RolesPage } from './admin/RolesPage';
import { StaffPage } from './admin/StaffPage';
import { AdminLayout } from './layouts/AdminLayout';
import { SettingsPage } from './admin/SettingsPage';
import { GalleryAdminPage, HeroPage, HomeContentPage, MessagesPage, PagesContentPage } from './admin/WebsitePages';
import { CategoriesPage } from './admin/CategoriesPage';
import { MenuItemsPage } from './admin/MenuItemsPage';
import { OptionGroupsPage } from './admin/OptionGroupsPage';
import { HomePage } from './pages/HomePage';
import { AboutPage, ContactPage, GalleryPage, LegalPage } from './pages/InfoPages';
import { MenuPage } from './pages/MenuPage';
import { ReservationPage, ReservePage } from './pages/ReservePages';
import { HoursPage, ReservationsPage } from './admin/HoursReservationsPages';
import { OrdersPage } from './admin/OrdersPage';
import { CustomersPage, OffersPage as OffersAdminPage, ReviewsAdminPage } from './admin/Phase8Pages';
import { OffersPage, ReviewsPage } from './pages/OffersReviewsPages';
import { MyOrdersPage, OrderStatusPage } from './pages/OrderPages';
import { ProductPage } from './pages/ProductPage';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/about" element={<AboutPage />} />
      <Route path="/gallery" element={<GalleryPage />} />
      <Route path="/contact" element={<ContactPage />} />
      <Route path="/order/:publicId" element={<OrderStatusPage />} />
      <Route path="/orders" element={<MyOrdersPage />} />
      <Route path="/offers" element={<OffersPage />} />
      <Route path="/reviews" element={<ReviewsPage />} />
      <Route path="/reserve" element={<ReservePage />} />
      <Route path="/reservation/:code" element={<ReservationPage />} />
      <Route path="/privacy" element={<LegalPage kind="privacy" />} />
      <Route path="/terms" element={<LegalPage kind="terms" />} />
      <Route path="/menu" element={<MenuPage />} />
      <Route path="/menu/:slug" element={<ProductPage />} />

      <Route path="/admin/login" element={<LoginPage />} />
      <Route path="/admin/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/admin/reset-password" element={<ResetPasswordPage />} />
      <Route path="/admin/change-password" element={<ForcedChangePasswordPage />} />
      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="staff" element={<StaffPage />} />
        <Route path="roles" element={<RolesPage />} />
        <Route path="audit-logs" element={<AuditLogPage />} />
        <Route path="menu" element={<MenuItemsPage />} />
        <Route path="categories" element={<CategoriesPage />} />
        <Route path="options" element={<OptionGroupsPage />} />
        <Route path="homepage" element={<HomeContentPage />} />
        <Route path="hero" element={<HeroPage />} />
        <Route path="gallery" element={<GalleryAdminPage />} />
        <Route path="pages" element={<PagesContentPage />} />
        <Route path="messages" element={<MessagesPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="hours" element={<HoursPage />} />
        <Route path="reservations" element={<ReservationsPage />} />
        <Route path="orders" element={<OrdersPage />} />
        <Route path="customers" element={<CustomersPage />} />
        <Route path="offers" element={<OffersAdminPage />} />
        <Route path="reviews" element={<ReviewsAdminPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
