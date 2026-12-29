import express, { Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import { corsMiddleware } from './middleware/cors.js';
import { requestLogger } from './middleware/requestLogger.js';
import { errorHandler } from './middleware/errorHandler.js';
import { checkDatabaseHealth } from './db/connection.js';
import { swaggerDocument } from './config/swagger.js';
import apiRouter from './routes/index.js';
import { authenticate } from './middleware/authenticate.js';
import { exportEmployees } from './modules/hrms/hrmsController.js';

export const app = express();
app.set('etag', false);

// Prevent cross-subdomain CORS cache poisoning (304 Not Modified with another origin's ACAO header)
app.use('/api', (req: Request, res: Response, next) => {
  res.setHeader('Vary', 'Origin');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// Base Middlewares
app.use(corsMiddleware);
app.use(cookieParser());
app.use(express.json({
  limit: '5mb',
  verify: (req: any, _res, buf) => {
    req.rawBody = buf.toString('utf8');
  }
}));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
app.use(requestLogger);

// Health Check Endpoint (System and Database failover status)
app.get('/health', async (req: Request, res: Response) => {
  const dbHealth = await checkDatabaseHealth();
  const isHealthy = dbHealth.primary.status === 'healthy' || dbHealth.backup.status === 'healthy';

  res.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'healthy' : 'unhealthy',
    service: 'archonnel-central-gateway',
    timestamp: new Date().toISOString(),
    database: dbHealth
  });
});

// CDN-hosted assets for Serverless compatibility (prevents ENOENT in Vercel/Lambda)
const SWAGGER_CSS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/swagger-ui/5.11.0/swagger-ui.min.css';
const SWAGGER_JS_URLS = [
  'https://cdnjs.cloudflare.com/ajax/libs/swagger-ui/5.11.0/swagger-ui-bundle.js',
  'https://cdnjs.cloudflare.com/ajax/libs/swagger-ui/5.11.0/swagger-ui-standalone-preset.js'
];

// Root Welcome Endpoint
app.get('/', (req: Request, res: Response) => {
  res.json({
    service: 'Archon Nell Central Backend Gateway',
    status: 'online',
    version: '1.0.0',
    documentation: '/docs',
    health: '/health',
    timestamp: new Date().toISOString()
  });
});

// Interactive Swagger UI API Documentation
app.use(
  '/api/docs',
  swaggerUi.serve,
  swaggerUi.setup(swaggerDocument, {
    customCssUrl: SWAGGER_CSS_URL,
    customJs: SWAGGER_JS_URLS,
    customSiteTitle: 'Archon Nell - API Documentation',
    customCss: '.swagger-ui .topbar { display: none }',
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      filter: true
    }
  })
);

// Redirect /docs to /api/docs
app.get('/docs', (req: Request, res: Response) => {
  res.redirect('/api/docs');
});

// Legacy HRMS frontend download URL. Keep this authenticated because it exports employee data.
app.get('/export-employees.php', authenticate, exportEmployees);

// Mount Central API Routes
app.use('/api/v1', apiRouter);

// 404 Handler
app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `The endpoint ${req.method} ${req.originalUrl} does not exist.`
    }
  });
});

// Central Error Handler
app.use(errorHandler);

export default app;
