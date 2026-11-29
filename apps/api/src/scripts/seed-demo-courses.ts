import 'reflect-metadata';
import { createPrismaClient } from '@luminai/database';
import { AuditService } from '../audit/audit.service.js';
import type { AppConfig } from '../config/env.schema.js';
import type { PrismaService } from '../database/prisma.service.js';
import { CourseAuthoringService } from '../courses/course-authoring.service.js';
import { DEMO_COURSES } from './demo-courses.js';
import { seedDemoCourses } from './demo-seed.js';

/**
 * Publishes the sample catalogue through the same authoring service the API uses,
 * so demo data goes through the same validation, snapshots and audit trail.
 * Idempotent: courses whose slug already exists are skipped.
 *
 *   pnpm --filter @luminai/api seed:demo
 */

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to load demo courses in production.');
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set.');

  const client = createPrismaClient({ connectionString, maxConnections: 2 });
  const prisma = { client } as PrismaService;
  // Only SESSION_SECRET is read (to hash client IPs, and there is no client IP here).
  const audit = new AuditService(prisma, { SESSION_SECRET: 'not-used-by-scripts' } as AppConfig);
  const authoring = new CourseAuthoringService(prisma, audit);

  try {
    const created = await seedDemoCourses(client, authoring);
    console.log(
      `Demo courses: ${created} published, ${DEMO_COURSES.length - created} already there.`,
    );
  } finally {
    await client.$disconnect();
  }
}

await main();
