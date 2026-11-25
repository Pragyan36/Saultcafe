import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { HomePage } from './pages/HomePage';
import { MenuPage } from './pages/MenuPage';

// Home and menu load immediately; everything else is split into its own chunk.
const AdminApp = lazy(() => import('./admin/AdminApp'));
const ProductPage = lazy(() => import('./pages/ProductPage').then((m) => ({ default: m.ProductPage })));
const info = () => import('./pages/InfoPages');
const AboutPage = lazy(() => info().then((m) => ({ default: m.AboutPage })));
const GalleryPage = lazy(() => info().then((m) => ({ default: m.GalleryPage })));
const ContactPage = lazy(() => info().then((m) => ({ default: m.ContactPage })));
const PrivacyPage = lazy(() => info().then((m) => ({ default: () => <m.LegalPage kind="privacy" /> })));
const TermsPage = lazy(() => info().then((m) => ({ default: () => <m.LegalPage kind="terms" /> })));
const orders = () => import('./pages/OrderPages');
const OrderStatusPage = lazy(() => orders().then((m) => ({ default: m.OrderStatusPage })));
const MyOrdersPage = lazy(() => orders().then((m) => ({ default: m.MyOrdersPage })));
const res = () => import('./pages/ReservePages');
const ReservePage = lazy(() => res().then((m) => ({ default: m.ReservePage })));
const ReservationPage = lazy(() => res().then((m) => ({ default: m.ReservationPage })));
const offers = () => import('./pages/OffersReviewsPages');
const OffersPage = lazy(() => offers().then((m) => ({ default: m.OffersPage })));
const ReviewsPage = lazy(() => offers().then((m) => ({ default: m.ReviewsPage })));

export function App() {
  return (
    <Suspense fallback={<div style={{ minHeight: '100vh', background: 'var(--dark)' }} aria-busy="true" />}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/menu" element={<MenuPage />} />
        <Route path="/menu/:slug" element={<ProductPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/gallery" element={<GalleryPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/order/:publicId" element={<OrderStatusPage />} />
        <Route path="/orders" element={<MyOrdersPage />} />
        <Route path="/offers" element={<OffersPage />} />
        <Route path="/reviews" element={<ReviewsPage />} />
        <Route path="/reserve" element={<ReservePage />} />
        <Route path="/reservation/:code" element={<ReservationPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/admin/*" element={<AdminApp />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
