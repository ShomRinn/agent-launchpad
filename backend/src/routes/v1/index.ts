import { Router, type IRouter } from 'express';
import authRoutes from './auth.routes.js';
import usersRoutes from './users.routes.js';
import charactersRoutes from './characters.routes.js';
import botsRoutes from './bots.routes.js';
import paymentsRoutes from './payments.routes.js';
import creatorsRoutes from './creators.routes.js';

const router: IRouter = Router();

// Auth routes
router.use('/auth', authRoutes);

// User routes
router.use('/users', usersRoutes);

// Character routes
router.use('/characters', charactersRoutes);

// Bot routes (nested under /characters/:id/bot/*)
router.use('/', botsRoutes);

// Payment routes
router.use('/payments', paymentsRoutes);

// Creator earnings & withdrawals
router.use('/creators', creatorsRoutes);

// Review routes (to be implemented)
// router.use('/reviews', reviewRoutes);

// Analytics routes (to be implemented)
// router.use('/analytics', analyticsRoutes);

export default router;
