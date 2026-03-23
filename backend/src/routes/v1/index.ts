import { Router, type IRouter } from 'express';
import authRoutes from './auth.routes.js';
import usersRoutes from './users.routes.js';
import charactersRoutes from './characters.routes.js';

const router: IRouter = Router();

// Auth routes
router.use('/auth', authRoutes);

// User routes
router.use('/users', usersRoutes);

// Character routes
router.use('/characters', charactersRoutes);

// Payment routes (to be implemented)
// router.use('/payments', paymentRoutes);

// Review routes (to be implemented)
// router.use('/reviews', reviewRoutes);

// Analytics routes (to be implemented)
// router.use('/analytics', analyticsRoutes);

export default router;
