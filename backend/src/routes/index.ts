import { Router, type IRouter } from 'express';
import healthRoutes from './health.js';
import v1Routes from './v1/index.js';

const router: IRouter = Router();

// Health check routes
router.use('/health', healthRoutes);

// API v1 routes
router.use('/v1', v1Routes);

export default router;
