/** Single source of truth for permission keys. Seeded into the Permission collection. */
export const PERMISSIONS = {
  'dashboard.read': ['Dashboard', 'View the dashboard'],
  'analytics.read': ['Analytics', 'View sales analytics'],
  'menu.read': ['Menu', 'View menu, categories and options'],
  'menu.write': ['Menu', 'Edit menu, prices and availability'],
  'orders.read': ['Orders', 'View orders'],
  'orders.write': ['Orders', 'Update order status'],
  'orders.refund': ['Orders', 'Refund and cancel paid orders'],
  'reservations.read': ['Reservations', 'View reservations'],
  'reservations.write': ['Reservations', 'Approve, edit and cancel reservations'],
  'customers.read': ['Customers', 'View customers'],
  'customers.write': ['Customers', 'Edit customer notes and details'],
  'content.read': ['Website', 'View website content'],
  'content.write': ['Website', 'Edit homepage, hero, gallery and pages'],
  'media.write': ['Website', 'Upload images and videos'],
  'offers.read': ['Offers', 'View coupons and promotions'],
  'offers.write': ['Offers', 'Manage coupons and promotions'],
  'reviews.read': ['Reviews', 'View reviews'],
  'reviews.write': ['Reviews', 'Moderate and reply to reviews'],
  'staff.read': ['Staff', 'View staff accounts'],
  'staff.write': ['Staff', 'Create, edit and disable staff accounts'],
  'roles.read': ['Staff', 'View roles'],
  'roles.write': ['Staff', 'Create and edit roles and permissions'],
  'settings.read': ['Settings', 'View restaurant settings and hours'],
  'settings.write': ['Settings', 'Edit restaurant settings and hours'],
  'notifications.read': ['Notifications', 'Receive notifications'],
  'audit.read': ['Security', 'View audit logs'],
} as const satisfies Record<string, readonly [string, string]>;

export type PermissionKey = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as PermissionKey[];
export const isPermissionKey = (k: string): k is PermissionKey => k in PERMISSIONS;

const without = (...keys: PermissionKey[]) => ALL_PERMISSIONS.filter((k) => !keys.includes(k));

export const SYSTEM_ROLES: { name: string; description: string; permissions: PermissionKey[] }[] = [
  { name: 'Owner', description: 'Full access to everything', permissions: ALL_PERMISSIONS },
  {
    name: 'Manager',
    description: 'Runs the restaurant day to day. Cannot change roles.',
    permissions: without('roles.write'),
  },
  {
    name: 'Staff',
    description: 'Front of house: orders, reservations, customers',
    permissions: [
      'dashboard.read',
      'menu.read',
      'orders.read',
      'orders.write',
      'reservations.read',
      'reservations.write',
      'customers.read',
      'reviews.read',
      'notifications.read',
    ],
  },
  {
    name: 'Kitchen',
    description: 'Sees and progresses orders',
    permissions: ['menu.read', 'orders.read', 'orders.write', 'notifications.read'],
  },
];
