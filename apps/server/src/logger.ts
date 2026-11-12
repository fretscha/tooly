import pino from 'pino';

export type Logger = pino.Logger;

export interface LoggerOptions {
  level: string;
  destination?: NodeJS.WritableStream;
}

export function createLogger(options: LoggerOptions): Logger {
  const config: pino.LoggerOptions = {
    level: options.level,
    timestamp: pino.stdTimeFunctions.isoTime,
    // Defence in depth: handlers must not log credentials in the first place.
    redact: ['req.headers.authorization', 'req.headers.cookie', 'authorization', 'token', 'key'],
  };
  return options.destination ? pino(config, options.destination) : pino(config);
}
