import type { User } from '@prisma/client';
import type { JwtPayload } from '../utils/jwt.js';

declare global {
  namespace Express {
    interface Request {
      user?: User;
      telegramUserId?: string;
      telegramInitData?: string;
      jwtPayload?: JwtPayload;
      sessionToken?: string;
    }
  }
}

export {};
