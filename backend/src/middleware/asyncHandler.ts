import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Forward async handler rejections to Express's error handler.
 *
 * Express 4 does not await route handlers, so a rejected promise escapes the
 * request lifecycle entirely and surfaces as a process-level
 * `unhandledRejection`. Wrapping turns it back into a normal 500 with the
 * request context intact.
 */
export function asyncHandler<P = Record<string, string>>(
  handler: (req: Request<P>, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler<P> {
  return (req, res, next) => {
    Promise.resolve(handler(req as Request<P>, res, next)).catch(next);
  };
}
