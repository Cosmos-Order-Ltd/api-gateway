import { Router, Request, Response } from 'express';
import axios from 'axios';

const router = Router();

interface ServiceHealth {
  name: string;
  url: string;
  status: 'healthy' | 'unhealthy' | 'unknown';
  responseTime?: number;
  error?: string;
}

interface GatewayHealthStatus {
  status: 'healthy' | 'unhealthy' | 'degraded';
  timestamp: string;
  service: string;
  version: string;
  uptime: number;
  services: ServiceHealth[];
  memory: {
    used: number;
    total: number;
    percentage: number;
  };
}

// Define downstream services to check
const downstreamServices = [
  { name: 'pms-backend', url: process.env.BACKEND_URL || 'http://pms-backend:5000' },
  { name: 'pms-core', url: process.env.CORE_URL || 'http://pms-core:3000' },
];

// Health check with downstream service monitoring
router.get('/health', async (req: Request, res: Response) => {
  const startTime = Date.now();
  let overallStatus: 'healthy' | 'unhealthy' | 'degraded' = 'healthy';

  // Check downstream services
  const serviceChecks: ServiceHealth[] = await Promise.all(
    downstreamServices.map(async (service) => {
      const checkStart = Date.now();
      try {
        const response = await axios.get(`${service.url}/health`, {
          timeout: 5000,
          validateStatus: (status) => status < 500, // Accept any status < 500
        });

        const responseTime = Date.now() - checkStart;
        const isHealthy = response.status === 200 && response.data.status === 'healthy';

        if (!isHealthy && overallStatus === 'healthy') {
          overallStatus = 'degraded';
        }

        return {
          name: service.name,
          url: service.url,
          status: isHealthy ? 'healthy' : 'unhealthy',
          responseTime,
        };
      } catch (error) {
        overallStatus = 'degraded';
        return {
          name: service.name,
          url: service.url,
          status: 'unhealthy' as const,
          responseTime: Date.now() - checkStart,
          error: error instanceof Error ? error.message : 'Unknown error',
        };
      }
    })
  );

  // Count unhealthy services
  const unhealthyServices = serviceChecks.filter((s) => s.status === 'unhealthy');
  if (unhealthyServices.length >= downstreamServices.length / 2) {
    overallStatus = 'unhealthy';
  }

  // Get memory usage
  const memoryUsage = process.memoryUsage();
  const totalMemory = memoryUsage.heapTotal;
  const usedMemory = memoryUsage.heapUsed;
  const memoryPercentage = Math.round((usedMemory / totalMemory) * 100);

  const healthStatus: GatewayHealthStatus = {
    status: overallStatus,
    timestamp: new Date().toISOString(),
    service: 'api-gateway',
    version: process.env.npm_package_version || '1.0.0',
    uptime: Math.floor(process.uptime()),
    services: serviceChecks,
    memory: {
      used: Math.round(usedMemory / 1024 / 1024), // MB
      total: Math.round(totalMemory / 1024 / 1024), // MB
      percentage: memoryPercentage,
    },
  };

  const responseTime = Date.now() - startTime;
  const statusCode = overallStatus === 'healthy' ? 200 : overallStatus === 'degraded' ? 200 : 503;

  res.status(statusCode).json({
    ...healthStatus,
    responseTime: `${responseTime}ms`,
  });
});

// Simple liveness check
router.get('/live', (req: Request, res: Response) => {
  res.status(200).json({
    status: 'alive',
    timestamp: new Date().toISOString(),
    service: 'api-gateway',
    uptime: Math.floor(process.uptime()),
  });
});

// Readiness check
router.get('/ready', (req: Request, res: Response) => {
  // Gateway is ready if it can respond
  res.status(200).json({
    status: 'ready',
    timestamp: new Date().toISOString(),
    service: 'api-gateway',
  });
});

export default router;