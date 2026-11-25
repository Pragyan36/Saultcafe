import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { NotificationsBell } from '../components/admin/NotificationsBell';
import { useAuth } from '../hooks/useAuth';
import '../styles/admin.css';

/** Sidebar entries. Each phase adds its sections here; an entry only shows if the user has its permission. */
export const ADMIN_NAV: { to: string; label: string; perm: string; end?: boolean }[] = [
  { to: '/admin', label: 'Dashboard', perm: 'dashboard.read', end: true },
  { to: '/admin/orders', label: 'Orders', perm: 'orders.read' },
  { to: '/admin/reservations', label: 'Reservations', perm: 'reservations.read' },
  { to: '/admin/menu', label: 'Menu items', perm: 'menu.read' },
  { to: '/admin/categories', label: 'Categories', perm: 'menu.read' },
  { to: '/admin/options', label: 'Options', perm: 'menu.read' },
  { to: '/admin/customers', label: 'Customers', perm: 'customers.read' },
  { to: '/admin/offers', label: 'Offers & coupons', perm: 'offers.read' },
  { to: '/admin/reviews', label: 'Reviews', perm: 'reviews.read' },
  { to: '/admin/messages', label: 'Messages', perm: 'customers.read' },
  { to: '/admin/homepage', label: 'Homepage', perm: 'content.read' },
  { to: '/admin/hero', label: 'Hero video', perm: 'content.read' },
  { to: '/admin/gallery', label: 'Gallery', perm: 'content.read' },
  { to: '/admin/pages', label: 'Pages', perm: 'content.read' },
  { to: '/admin/hours', label: 'Opening hours', perm: 'settings.read' },
  { to: '/admin/settings', label: 'Settings', perm: 'settings.read' },
  { to: '/admin/staff', label: 'Staff', perm: 'staff.read' },
  { to: '/admin/roles', label: 'Roles & permissions', perm: 'roles.read' },
  { to: '/admin/audit-logs', label: 'Audit log', perm: 'audit.read' },
];

export function AdminLayout() {
  const { me, loading, can, logout } = useAuth();
  const loc = useLocation();
  const nav = useNavigate();
  if (loading) return <div className="auth-wrap" aria-busy="true" />;
  if (!me) return <Navigate to="/admin/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (me.mustChangePassword) return <Navigate to="/admin/change-password" replace />;

  return (
    <div className="admin">
      <aside className="side">
        <div className="brandrow">
          <img src="/media/logo-160.png" alt="" width={44} height={44} />
          <span>
            <b>SAULT admin</b>
            <small>Moonah</small>
          </span>
        </div>
        {can('notifications.read') && <NotificationsBell />}
        <nav aria-label="Admin">
          {ADMIN_NAV.filter((n) => can(n.perm)).map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}>
              {n.label}
            </NavLink>
          ))}
          <NavLink to="/admin/account">My account</NavLink>
        </nav>
        <div className="who">
          <span>
            <b>{me.name}</b>
            {me.role?.name}
          </span>
          <button
            className="link-btn"
            onClick={async () => {
              await logout();
              nav('/admin/login', { replace: true });
            }}
          >
            Sign out
          </button>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}

/** Wrap a page that needs a permission. */
export function RequirePerm({ perm, children }: { perm: string; children: React.ReactNode }) {
  const { can } = useAuth();
  if (!can(perm)) {
    return (
      <div className="card empty-state" role="alert">
        You don't have access to this section. Ask the owner if you need it.
      </div>
    );
  }
  return <>{children}</>;
}
