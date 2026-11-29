import { Router, type Request } from 'express';
import { logger } from '../../config/logger.js';
import { permit } from '../../middleware/auth.js';
import { ah } from '../../utils/http.js';
import { AuditLog } from '../audit/audit.js';
import { MenuItem } from '../menu/menu.models.js';
import { User } from '../users/models.js';
import type { PermissionKey } from '../users/permissions.js';

/**
 * Dashboard widgets are registered by each module, so the dashboard only shows real data
 * from features that exist and that the viewer is allowed to see.
 */
type Widget = { key: string; permission: PermissionKey; load: (req: Request) => Promise<unknown> };
const widgets: Widget[] = [];

export function registerDashboardWidget(w: Widget) {
  if (!widgets.some((x) => x.key === w.key)) widgets.push(w);
}

registerDashboardWidget({
  key: 'staff',
  permission: 'staff.read',
  load: async () => ({ active: await User.countDocuments({ isActive: true, deletedAt: null }) }),
});

registerDashboardWidget({
  key: 'menu',
  permission: 'menu.read',
  load: async () => {
    const [items, soldOut] = await Promise.all([
      MenuItem.countDocuments({ deletedAt: null }),
      MenuItem.find({ deletedAt: null, isAvailable: false }).select('name').sort({ name: 1 }).limit(20).lean(),
    ]);
    return { items, soldOut: soldOut.map((i) => ({ id: String(i._id), name: i.name })) };
  },
});

registerDashboardWidget({
  key: 'recentActivity',
  permission: 'audit.read',
  load: async () =>
    AuditLog.find({ $nor: [{ action: /^auth\.login/ }, { action: /^auth\.refresh/ }] })
      .sort({ createdAt: -1 })
      .limit(8)
      .select('action entity entityId actorEmail createdAt')
      .lean(),
});

export const dashboardRouter = Router();

dashboardRouter.get(
  '/',
  permit('dashboard.read'),
  ah(async (req, res) => {
    const visible = widgets.filter((w) => req.user!.permissions.has(w.permission));
    // One broken widget must not take down the whole dashboard.
    const results = await Promise.allSettled(visible.map((w) => w.load(req)));
    const out: Record<string, unknown> = {};
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') out[visible[i]!.key] = r.value;
      else logger.error({ err: r.reason, widget: visible[i]!.key }, 'dashboard widget failed');
    });
    res.json({ generatedAt: new Date().toISOString(), widgets: out });
  }),
);
