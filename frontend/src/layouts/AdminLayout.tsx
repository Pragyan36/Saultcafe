import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { NotificationsBell } from '../components/admin/NotificationsBell';
import { useAuth } from '../hooks/useAuth';
import '../styles/admin.css';

/** Sidebar entries. Each phase adds its sections here; an entry only shows if the user has its permission. */
export const ADMIN_NAV: { to: string; label: string; perm: string; end?: boolean; group: string }[] = [
  { to: '/admin', label: 'Dashboard', perm: 'dashboard.read', end: true, group: 'Today' },
  { to: '/admin/orders', label: 'Orders', perm: 'orders.read', group: 'Today' },
  { to: '/admin/reservations', label: 'Reservations', perm: 'reservations.read', group: 'Today' },
  { to: '/admin/messages', label: 'Messages', perm: 'customers.read', group: 'Today' },
  { to: '/admin/menu', label: 'Menu items', perm: 'menu.read', group: 'Menu' },
  { to: '/admin/categories', label: 'Categories', perm: 'menu.read', group: 'Menu' },
  { to: '/admin/options', label: 'Options', perm: 'menu.read', group: 'Menu' },
  { to: '/admin/customers', label: 'Customers', perm: 'customers.read', group: 'Guests' },
  { to: '/admin/offers', label: 'Offers & coupons', perm: 'offers.read', group: 'Guests' },
  { to: '/admin/reviews', label: 'Reviews', perm: 'reviews.read', group: 'Guests' },
  { to: '/admin/analytics', label: 'Sales analytics', perm: 'analytics.read', group: 'Guests' },
  { to: '/admin/homepage', label: 'Homepage', perm: 'content.read', group: 'Website' },
  { to: '/admin/hero', label: 'Hero video', perm: 'content.read', group: 'Website' },
  { to: '/admin/gallery', label: 'Gallery', perm: 'content.read', group: 'Website' },
  { to: '/admin/pages', label: 'Pages', perm: 'content.read', group: 'Website' },
  { to: '/admin/hours', label: 'Opening hours', perm: 'settings.read', group: 'Business' },
  { to: '/admin/settings', label: 'Settings', perm: 'settings.read', group: 'Business' },
  { to: '/admin/staff', label: 'Staff', perm: 'staff.read', group: 'Business' },
  { to: '/admin/roles', label: 'Roles & permissions', perm: 'roles.read', group: 'Business' },
  { to: '/admin/audit-logs', label: 'Audit log', perm: 'audit.read', group: 'Business' },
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
          {[...new Set(ADMIN_NAV.map((n) => n.group))].map((g) => {
            const items = ADMIN_NAV.filter((n) => n.group === g && can(n.perm));
            if (!items.length) return null;
            return (
              <div key={g} role="group" aria-label={g}>
                <div className="nav-group">{g}</div>
                {items.map((n) => (
                  <NavLink key={n.to} to={n.to} end={n.end}>
                    {n.label}
                  </NavLink>
                ))}
              </div>
            );
          })}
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
