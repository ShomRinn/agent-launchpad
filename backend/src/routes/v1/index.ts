import { Router, type IRouter } from 'express';
import authRoutes from './auth.routes.js';
import usersRoutes from './users.routes.js';
import charactersRoutes from './characters.routes.js';
import botsRoutes from './bots.routes.js';
import paymentsRoutes from './payments.routes.js';
import creatorsRoutes from './creators.routes.js';
import analyticsRoutes from './analytics.routes.js';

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

// Analytics routes (character analytics + top charts + platform stats)
router.use('/', analyticsRoutes);

// Review routes
import reviewsRoutes from './reviews.routes.js';
router.use('/', reviewsRoutes);

// Admin routes
import adminRoutes from './admin.routes.js';
router.use('/admin', adminRoutes);

// Voice preview routes (wizard sample playback)
import voiceRoutes from './voice.routes.js';
router.use('/', voiceRoutes);

export default router;
