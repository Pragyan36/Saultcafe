import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../utils/http.js';
import { dashboardRouter } from './analytics/dashboard.js';
import { auditRouter } from './audit/audit.routes.js';
import { menuAdminRouter } from './menu/menu.admin.routes.js';
import { settingsAdminRouter } from './settings/settings.js';
import { contactAdminRouter } from './content/contact.js';
import { contentAdminRouter } from './content/content.js';
import { galleryAdminRouter } from './gallery/gallery.js';
import { heroAdminRouter } from './hero/hero.js';
import { uploadsRouter } from './uploads/uploads.routes.js';
import { hoursAdminRouter } from './opening-hours/hours.js';
import { reservationsAdminRouter } from './reservations/reservations.js';
import { ordersAdminRouter } from './orders/orders.js';
import { customersAdminRouter } from './customers/customers.js';
import { notificationsAdminRouter } from './notifications/notifications.js';
import { offersAdminRouter } from './offers/offers.js';
import { reviewsAdminRouter } from './reviews/reviews.js';
import { analyticsRouter } from './analytics/analytics.js';
import { rolesRouter } from './staff/roles.routes.js';
import { staffRouter } from './staff/staff.routes.js';
import { rebuildSiteOnPublicEdits } from './siteRebuild.js';

/** Everything under /api/admin requires a signed-in staff user with a settled password. */
export const adminRouter = Router();

adminRouter.use(requireAuth);
adminRouter.use((req, _res, next) => {
  if (req.user?.mustChangePassword) {
    return next(new HttpError(403, 'PASSWORD_CHANGE_REQUIRED', 'Please set a new password before continuing.'));
  }
  next();
});
adminRouter.use(rebuildSiteOnPublicEdits);

adminRouter.use('/dashboard', dashboardRouter);
adminRouter.use('/staff', staffRouter);
adminRouter.use('/roles', rolesRouter);
adminRouter.use('/audit-logs', auditRouter);
adminRouter.use('/menu', menuAdminRouter);
adminRouter.use('/settings', settingsAdminRouter);
adminRouter.use('/uploads', uploadsRouter);
adminRouter.use('/hero', heroAdminRouter);
adminRouter.use('/content', contentAdminRouter);
adminRouter.use('/gallery', galleryAdminRouter);
adminRouter.use('/messages', contactAdminRouter);
adminRouter.use('/hours', hoursAdminRouter);
adminRouter.use('/reservations', reservationsAdminRouter);
adminRouter.use('/orders', ordersAdminRouter);
adminRouter.use('/customers', customersAdminRouter);
adminRouter.use('/offers', offersAdminRouter);
adminRouter.use('/reviews', reviewsAdminRouter);
adminRouter.use('/notifications', notificationsAdminRouter);
adminRouter.use('/analytics', analyticsRouter);
