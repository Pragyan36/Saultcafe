export type Paged<T> = { items: T[]; page: number; limit: number; total: number };

export interface Me {
  id: string;
  email: string;
  name: string;
  mustChangePassword: boolean;
  role: { id: string; name: string } | null;
  permissions: string[];
}

export interface StaffUser {
  _id: string;
  name: string;
  email: string;
  role: { _id: string; name: string } | string;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt?: string;
  lockedUntil?: string;
  createdAt: string;
}

export interface RoleT {
  _id: string;
  name: string;
  description: string;
  permissions: string[];
  isSystem: boolean;
  userCount?: number;
}

export interface PermissionT {
  key: string;
  group: string;
  description: string;
}

export interface AuditEntry {
  _id: string;
  action: string;
  entity: string;
  entityId?: string;
  actorEmail?: string;
  ip?: string;
  before?: unknown;
  after?: unknown;
  createdAt: string;
}
