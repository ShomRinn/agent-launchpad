import type { Request, Response, NextFunction } from 'express';
import type { ZodSchema, ZodError } from 'zod';
import { sendError, ErrorCodes } from '../utils/response.js';

interface ValidationSchemas {
  body?: ZodSchema;
  query?: ZodSchema;
  params?: ZodSchema;
}

export function validate(schemas: ValidationSchemas) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (schemas.body) {
        req.body = await schemas.body.parseAsync(req.body);
      }
      if (schemas.query) {
        req.query = await schemas.query.parseAsync(req.query);
      }
      if (schemas.params) {
        req.params = await schemas.params.parseAsync(req.params);
      }
      next();
    } catch (error) {
      const zodError = error as ZodError;
      const details = zodError.errors.map((e) => ({
        path: e.path.join('.'),
        message: e.message,
      }));
      sendError(res, ErrorCodes.VALIDATION_ERROR, 'Validation failed', 400, details);
    }
  };
}
