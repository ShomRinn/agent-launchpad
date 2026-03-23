import pino from 'pino';
import { env, isDev } from '../config/index.js';

const loggerOptions: pino.LoggerOptions = {
  level: env.LOG_LEVEL,
  base: {
    env: env.NODE_ENV,
  },
};

if (isDev) {
  loggerOptions.transport = {
    target: 'pino-pretty',
    options: {
      colorize: true,
      translateTime: 'SYS:standard',
      ignore: 'pid,hostname',
    },
  };
}

export const logger = pino(loggerOptions);

export const createChildLogger = (name: string): pino.Logger => {
  return logger.child({ module: name });
};
