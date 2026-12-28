export type LogLevel = 'info' | 'warn' | 'error';

export function logJson(
  level: LogLevel,
  event: string,
  meta?: Record<string, unknown>,
): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(meta ?? {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  info: (event: string, meta?: Record<string, unknown>): void => logJson('info', event, meta),
  warn: (event: string, meta?: Record<string, unknown>): void => logJson('warn', event, meta),
  error: (event: string, meta?: Record<string, unknown>): void => logJson('error', event, meta),
};
