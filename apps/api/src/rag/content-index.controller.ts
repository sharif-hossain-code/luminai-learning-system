import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ErrorCode } from '@luminai/contracts';
import { RoleCode } from '@luminai/database';
import { z } from 'zod';
import { AppError } from '../common/app-error.js';
import { PrismaService } from '../database/prisma.service.js';
import { type AuthContext, CurrentAuth, Roles } from '../identity/auth-context.js';
import { ContentIndexQueue } from './content-index.queue.js';
import { ContentIndexer } from './content-indexer.service.js';

const uuid = { schema: z.uuid() };

/**
 * The mentor's search index for a course (Course studio). Editors see their own
 * courses' status; only administrators start a re-index.
 */
@Controller('admin/courses/:courseId/content-index')
@Roles(RoleCode.CONTENT_EDITOR, RoleCode.ADMIN)
export class ContentIndexController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly indexer: ContentIndexer,
    private readonly queue: ContentIndexQueue,
  ) {}

  private async assertCanView(auth: AuthContext, courseId: string): Promise<void> {
    const course = await this.prisma.client.course.findUnique({
      where: { id: courseId },
      select: { ownerId: true },
    });
    if (!course) {
      throw new AppError(ErrorCode.RESOURCE_NOT_FOUND, HttpStatus.NOT_FOUND, 'Course not found.');
    }
    if (auth.role !== RoleCode.ADMIN && course.ownerId !== auth.userId) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        HttpStatus.FORBIDDEN,
        'Only the course owner or an administrator can see this course.',
      );
    }
  }

  @Get()
  async get(@CurrentAuth() auth: AuthContext, @Param('courseId', uuid) courseId: string) {
    await this.assertCanView(auth, courseId);
    return { data: await this.indexer.summary(courseId, auth.role === RoleCode.ADMIN) };
  }

  @Post()
  @Roles(RoleCode.ADMIN)
  @HttpCode(HttpStatus.ACCEPTED)
  async reindex(@CurrentAuth() auth: AuthContext, @Param('courseId', uuid) courseId: string) {
    await this.assertCanView(auth, courseId);
    const versionId = await this.indexer.liveVersionId(courseId);
    if (!versionId) {
      throw new AppError(
        ErrorCode.CONFLICT,
        HttpStatus.CONFLICT,
        'Publish the course first: only published versions are indexed.',
      );
    }
    await this.queue.version(versionId);
    return { data: await this.indexer.summary(courseId, true) };
  }
}
