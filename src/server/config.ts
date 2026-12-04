import dotenv from 'dotenv';

dotenv.config();

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  isProduction: boolean;
  corsOrigins: string[];
}

export function loadServerConfig(): ServerConfig {
  const rawPort = Number.parseInt(process.env.PORT ?? '3000', 10);
  const port = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 3000;
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const isProduction = nodeEnv === 'production';

  const rawCors = process.env.CORS_ORIGIN ?? 'http://localhost:3000';
  const corsOrigins = rawCors
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    port,
    nodeEnv,
    isProduction,
    corsOrigins,
  };
}
