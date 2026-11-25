import type { PermissionKey } from '../modules/users/permissions.js';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
        name: string;
        roleId: string;
        roleName: string;
        permissions: Set<PermissionKey>;
        mustChangePassword: boolean;
      };
      requestId?: string;
    }
  }
}

export {};
