import "./loadEnv";
import express from "express";
import accountsRouter from "./routes/accounts";
import auditRouter from "./routes/audit";
import communityRouter from "./routes/community";
import communicationHubRouter from "./routes/communicationHub";
import growthSupportRouter from "./routes/growthSupport";
import healthRouter from "./routes/health";
import helplineRouter from "./routes/helpline";
import i18nRouter from "./routes/i18n";
import paymentsRouter from "./routes/payments";
import passengerRouter from "./routes/passenger";
import smsIntakeRouter from "./routes/smsIntake";
import speechRouter from "./routes/speech";
import syncRouter from "./routes/sync";
import telemetryRouter from "./routes/telemetry";
import { authenticateBearer } from "./middleware/authenticateBearer";
import { corsMiddleware } from "./middleware/cors";
import { globalErrorHandler, notFoundHandler } from "./middleware/errorHandler";
import { rateLimit } from "./middleware/rateLimit";

export function createApp(): express.Express {
  const app = express();

  app.use(corsMiddleware());
  app.use(express.json({ limit: '32kb' }));
  app.use(express.urlencoded({ extended: true, limit: '16kb', parameterLimit: 20 }));
  app.use(authenticateBearer());
  app.use(healthRouter);
  app.use("/api/v1/audit", rateLimit({
    limit: 10,
    windowSeconds: 60,
    namespace: 'auth',
    redisUrl: process.env.REDIS_URL,
    allowMemoryFallback:
      process.env.NODE_ENV !== 'production' &&
      process.env.KONA_ALLOW_IN_MEMORY_RATE_LIMIT === 'true',
  }));
  app.use("/api/v1/sms", rateLimit({
    limit: 30,
    windowSeconds: 60,
    namespace: 'sms',
    redisUrl: process.env.REDIS_URL,
    allowMemoryFallback:
      process.env.NODE_ENV !== 'production' &&
      process.env.KONA_ALLOW_IN_MEMORY_RATE_LIMIT === 'true',
  }));
  app.use("/api/v1/sync", rateLimit({
    limit: 30,
    windowSeconds: 60,
    namespace: 'sync',
    redisUrl: process.env.REDIS_URL,
    allowMemoryFallback:
      process.env.NODE_ENV !== 'production' &&
      process.env.KONA_ALLOW_IN_MEMORY_RATE_LIMIT === 'true',
  }));
  app.use("/api/v1/communications", rateLimit({
    limit: 60,
    windowSeconds: 60,
    namespace: 'communication-hub',
    redisUrl: process.env.REDIS_URL,
    allowMemoryFallback:
      process.env.NODE_ENV !== 'production' &&
      process.env.KONA_ALLOW_IN_MEMORY_RATE_LIMIT === 'true',
  }));
  app.use("/api/v1/growth-support", rateLimit({
    limit: 30,
    windowSeconds: 60,
    namespace: 'growth-support',
    redisUrl: process.env.REDIS_URL,
    allowMemoryFallback:
      process.env.NODE_ENV !== 'production' &&
      process.env.KONA_ALLOW_IN_MEMORY_RATE_LIMIT === 'true',
  }));
  app.use("/api/v1/telemetry", rateLimit({
    limit: 60,
    windowSeconds: 60,
    namespace: 'telemetry',
    redisUrl: process.env.REDIS_URL,
    allowMemoryFallback:
      process.env.NODE_ENV !== 'production' &&
      process.env.KONA_ALLOW_IN_MEMORY_RATE_LIMIT === 'true',
  }));
  app.use("/api/v1/accounts", rateLimit({
    limit: 30,
    windowSeconds: 60,
    namespace: 'accounts',
    redisUrl: process.env.REDIS_URL,
    allowMemoryFallback:
      process.env.NODE_ENV !== 'production' &&
      process.env.KONA_ALLOW_IN_MEMORY_RATE_LIMIT === 'true',
  }));
  app.use("/api/v1/speech", rateLimit({
    limit: 30,
    windowSeconds: 60,
    namespace: 'speech',
    redisUrl: process.env.REDIS_URL,
    allowMemoryFallback:
      process.env.NODE_ENV !== 'production' &&
      process.env.KONA_ALLOW_IN_MEMORY_RATE_LIMIT === 'true',
  }));
  app.use("/api/v1/community", rateLimit({
    limit: 60,
    windowSeconds: 60,
    namespace: 'community',
    redisUrl: process.env.REDIS_URL,
    allowMemoryFallback:
      process.env.NODE_ENV !== 'production' &&
      process.env.KONA_ALLOW_IN_MEMORY_RATE_LIMIT === 'true',
  }));
  app.use("/api/v1/helpline", rateLimit({
    limit: 60,
    windowSeconds: 60,
    namespace: 'helpline',
    redisUrl: process.env.REDIS_URL,
    allowMemoryFallback:
      process.env.NODE_ENV !== 'production' &&
      process.env.KONA_ALLOW_IN_MEMORY_RATE_LIMIT === 'true',
  }));
  app.use("/api/v1/i18n", rateLimit({
    limit: 120,
    windowSeconds: 60,
    namespace: 'i18n',
    redisUrl: process.env.REDIS_URL,
    allowMemoryFallback:
      process.env.NODE_ENV !== 'production' &&
      process.env.KONA_ALLOW_IN_MEMORY_RATE_LIMIT === 'true',
  }));
  app.use("/api/v1/payments", rateLimit({
    limit: 60,
    windowSeconds: 60,
    namespace: 'payments',
    redisUrl: process.env.REDIS_URL,
    allowMemoryFallback:
      process.env.NODE_ENV !== 'production' &&
      process.env.KONA_ALLOW_IN_MEMORY_RATE_LIMIT === 'true',
  }));
  app.use("/api/v1/accounts", accountsRouter);
  app.use("/api/v1/speech", speechRouter);
  app.use("/api/v1/community", communityRouter);
  app.use("/api/v1/helpline", helplineRouter);
  app.use("/api/v1/i18n", i18nRouter);
  app.use("/api/v1/payments", paymentsRouter);
  app.use("/api/v1/passenger", passengerRouter);
  app.use("/api/v1/audit", auditRouter);
  app.use("/api/v1/sms", smsIntakeRouter);
  app.use("/api/v1/sync", syncRouter);
  app.use("/api/v1/communications", communicationHubRouter);
  app.use("/api/v1/growth-support", growthSupportRouter);
  app.use("/api/v1/telemetry", telemetryRouter);

  app.get("/", (_req, res) => {
    res.json({ status: "success", message: "KONA Transport OS API is running" });
  });

  app.use(notFoundHandler);
  app.use(globalErrorHandler);

  return app;
}

export const app = createApp();

if (require.main === module) {
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? "0.0.0.0";

  app.listen(port, host, () => {
    console.log(`KONA server listening on http://${host}:${port}`);
  });
}
