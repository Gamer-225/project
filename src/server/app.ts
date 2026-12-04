import express, {type Express, type NextFunction, type Request, type Response} from 'express';
import helmet from 'helmet';
import type {ServerConfig} from './config.ts';
import {createHttpRateMiddleware} from './rateLimit.ts';
import {ALLOWED_EXPIRATION_SECONDS, type RamRoomStore} from './roomStore.ts';

export function createExpressApp(config: ServerConfig, roomStore: RamRoomStore): Express {
  const app = express();

  
  app.get("/api/health", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({
      status: "ok"
    });
  });


  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Strict security headers and Content Security Policy (Phase 5 hardened)
  app.use(
    helmet({
      frameguard: config.isProduction ? {action: 'deny'} : false,
      crossOriginEmbedderPolicy: false,
      referrerPolicy: {policy: 'no-referrer'},
      contentSecurityPolicy: config.isProduction
        ? {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'"],
              styleSrc: ["'self'", 'https://fonts.googleapis.com'],
              fontSrc: ["'self'", 'https://fonts.gstatic.com'],
              imgSrc: ["'self'", 'data:', 'blob:'],
              connectSrc: ["'self'", 'ws:', 'wss:'],
              objectSrc: ["'none'"],
              baseUri: ["'self'"],
              frameAncestors: ["'none'"],
            },
          }
        : false,
    }),
  );

  // Restrict browser capabilities not used by STEALTH
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Origin-restricted CORS
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestOrigin = req.headers.origin;
    if (requestOrigin && config.corsOrigins.includes(requestOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', requestOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({limit: '32kb'}));

  // Disable browser and proxy caching on all API routes
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  const roomCreateLimiter = createHttpRateMiddleware({windowMs: 60_000, maxRequests: 20});
  const roomValidateLimiter = createHttpRateMiddleware({windowMs: 60_000, maxRequests: 40});

  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'ok',
      service: 'stealth-relay',
      phase: 7,
      storage: 'ram-only',
      e2ee: 'ecdh-p256-hkdf-sha256-aes256gcm',
      wsPath: '/ws',
      activeRooms: roomStore.getActiveRoomCount(),
      environment: config.nodeEnv,
      timestamp: new Date().toISOString(),
    });
  });

  // Create temporary encrypted relay room
  app.post('/api/rooms', roomCreateLimiter, (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const roomExpirySeconds = Number(body.roomExpirySeconds);
    const defaultMessageTtlSeconds = Number(body.defaultMessageTtlSeconds);

    if (
      !ALLOWED_EXPIRATION_SECONDS.has(roomExpirySeconds) ||
      !ALLOWED_EXPIRATION_SECONDS.has(defaultMessageTtlSeconds)
    ) {
      res.status(400).json({
        error: 'Invalid expiration configuration. Allowed durations: 30, 60, 300, 900, 3600 seconds.',
      });
      return;
    }

    try {
      const created = roomStore.createRoom({
        roomExpirySeconds,
        defaultMessageTtlSeconds,
      });
      res.status(201).json(created);
    } catch {
      res.status(503).json({
        error: 'Relay capacity reached. Please retry shortly.',
      });
    }
  });

  // Validate room code and invite token via POST body (never URL query logs)
  app.post('/api/rooms/validate', roomValidateLimiter, (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const roomCode = typeof body.roomCode === 'string' ? body.roomCode.trim().toUpperCase() : '';
    const inviteToken = typeof body.inviteToken === 'string' ? body.inviteToken.trim() : '';

    if (!/^[A-Z0-9-]{6,24}$/.test(roomCode) || inviteToken.length < 16) {
      res.status(400).json({error: 'Invalid room code or invitation token format.'});
      return;
    }

    const room = roomStore.validateRoomAccess(roomCode, inviteToken);
    if (!room) {
      res.status(404).json({error: 'Room not found, expired, or invitation token rejected.'});
      return;
    }

    res.status(200).json({
      roomCode: room.roomCode,
      createdAt: room.createdAt,
      expiresAt: room.expiresAt,
      defaultMessageTtlSeconds: room.defaultMessageTtlSeconds,
      participantCount: room.participants.size,
    });
  });

  // Explicit room destruction endpoint (requires valid invite token)
  app.delete('/api/rooms/:roomCode', roomValidateLimiter, (req: Request, res: Response) => {
    const roomCode = String(req.params.roomCode || '').trim().toUpperCase();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const inviteToken = typeof body.inviteToken === 'string' ? body.inviteToken.trim() : '';

    const room = roomStore.validateRoomAccess(roomCode, inviteToken);
    if (!room) {
      res.status(404).json({error: 'Room not found or unauthorized.'});
      return;
    }

    const sockets = roomStore.destroyRoom(room.roomCode);
    for (const sock of sockets) {
      if (sock.readyState === 1) {
        sock.send(JSON.stringify({type: 'room:destroyed', roomCode: room.roomCode}));
      }
      sock.close(4002, 'Room destroyed');
    }

    res.status(200).json({destroyed: true, roomCode: room.roomCode});
  });

  return app;
}
