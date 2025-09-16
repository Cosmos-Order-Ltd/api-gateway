import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { createProxyMiddleware } from 'http-proxy-middleware';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 8080;

// Security middleware
app.use(helmet());
app.use(cors({
  origin: process.env.NODE_ENV === 'production'
    ? [
        'https://admin.pms.domain.com',
        'https://guest.pms.domain.com',
        'https://staff.pms.domain.com',
        'https://marketplace.pms.domain.com'
      ]
    : [
        'http://localhost:3010',
        'http://localhost:3011',
        'http://localhost:3012',
        'http://localhost:3013',
        'http://localhost:8080'
      ],
  credentials: true
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000, // limit each IP to 1000 requests per windowMs
  message: 'Too many requests from this IP, please try again later.'
});
app.use(limiter);

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Request logging
app.use((req, _res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.path} from ${req.ip}`);
  next();
});

// Service configuration
const services = {
  backend: {
    target: 'http://localhost:5000',
    pathRewrite: { '^/api/backend': '' }
  },
  core: {
    target: 'http://localhost:3000',
    pathRewrite: { '^/api/core': '/api/v1' }
  },
  admin: {
    target: 'http://localhost:3001',
    pathRewrite: { '^/api/admin': '/api' }
  },
  guest: {
    target: 'http://localhost:3002',
    pathRewrite: { '^/api/guest': '/api' }
  },
  staff: {
    target: 'http://localhost:3003',
    pathRewrite: { '^/api/staff': '/api' }
  },
  marketplace: {
    target: 'http://localhost:3004',
    pathRewrite: { '^/api/marketplace': '/api' }
  }
};

// Create proxy middleware for each service
Object.entries(services).forEach(([serviceName, config]) => {
  const proxyOptions = {
    target: config.target,
    changeOrigin: true,
    pathRewrite: config.pathRewrite,
    timeout: 30000,
    proxyTimeout: 30000,
    onError: (err: Error, _req: express.Request, res: express.Response) => {
      console.error(`❌ Proxy error for ${serviceName}:`, err.message);
      if (!res.headersSent) {
        res.status(503).json({
          success: false,
          message: `Service ${serviceName} is temporarily unavailable`,
          service: serviceName
        });
      }
    },
    onProxyReq: (_proxyReq: any, req: express.Request) => {
      console.log(`🔀 Proxying ${req.method} ${req.path} to ${serviceName} (${config.target})`);
    },
    onProxyRes: (proxyRes: any, _req: express.Request) => {
      console.log(`✅ Response from ${serviceName}: ${proxyRes.statusCode}`);
    }
  };

  app.use(`/api/${serviceName}`, createProxyMiddleware(proxyOptions));
});

// Health check endpoint
app.get('/health', (_req, res) => {
  res.json({
    status: 'OK',
    service: 'pms-api-gateway',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    services: Object.keys(services)
  });
});

// Service discovery endpoint
app.get('/api/services', (_req, res) => {
  res.json({
    success: true,
    services: Object.entries(services).map(([name, config]) => ({
      name,
      target: config.target,
      endpoint: `/api/${name}`
    }))
  });
});

// Default route for frontend applications
app.get('/', (_req, res) => {
  res.json({
    message: 'PMS API Gateway',
    version: '1.0.0',
    endpoints: {
      health: '/health',
      services: '/api/services',
      backend: '/api/backend/*',
      core: '/api/core/*',
      admin: '/api/admin/*',
      guest: '/api/guest/*',
      staff: '/api/staff/*',
      marketplace: '/api/marketplace/*'
    }
  });
});

// 404 handler
app.use('*', (_req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found',
    availableServices: Object.keys(services)
  });
});

// Error handling middleware
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Gateway error:', err);

  if (!res.headersSent) {
    res.status(500).json({
      success: false,
      message: 'Gateway error occurred'
    });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 PMS API Gateway running on port ${PORT}`);
  console.log(`📋 Health check: http://localhost:${PORT}/health`);
  console.log(`🔀 Routing services:`);
  Object.entries(services).forEach(([name, config]) => {
    console.log(`   • ${name}: /api/${name}/* → ${config.target}`);
  });
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully');
  process.exit(0);
});