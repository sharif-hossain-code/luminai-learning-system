import { LESSON_CONTENT_SCHEMA_VERSION } from '@luminai/contracts';
import { RoleCode, UserStatus, type PrismaClient } from '@luminai/database';
import type { CourseAuthoringService, Actor } from '../courses/course-authoring.service.js';
import { DEMO_COURSES } from './demo-courses.js';

export const DEMO_OWNER_EMAIL = 'content-team@luminai.local';

/**
 * Publishes the sample catalogue through the authoring service. Idempotent:
 * courses whose slug already exists are skipped. Returns how many were created.
 */
export async function seedDemoCourses(
  client: PrismaClient,
  authoring: CourseAuthoringService,
): Promise<number> {
  const adminRole = await client.role.findUniqueOrThrow({ where: { code: RoleCode.ADMIN } });
  // A content-team account that owns the samples. Its password hash is not a valid
  // hash, so nobody can sign in as it.
  const owner = await client.user.upsert({
    where: { email: DEMO_OWNER_EMAIL },
    update: {},
    create: {
      email: DEMO_OWNER_EMAIL,
      passwordHash: '!demo-content-owner-cannot-sign-in',
      roleId: adminRole.id,
      status: UserStatus.ACTIVE,
      emailVerifiedAt: new Date(),
      profile: { create: { displayName: 'Luminai content team' } },
    },
  });
  const actor: Actor = { userId: owner.id, sessionId: 'seed-script', role: RoleCode.ADMIN };
  const categories = new Map(
    (await client.category.findMany({ select: { id: true, slug: true } })).map((c) => [
      c.slug,
      c.id,
    ]),
  );

  let created = 0;
  for (const spec of DEMO_COURSES) {
    if (await client.course.findUnique({ where: { slug: spec.slug } })) continue;
    const categoryId = categories.get(spec.category);
    if (!categoryId) throw new Error(`Category ${spec.category} is missing; run pnpm db:seed.`);

    let course = await authoring.create(actor, {
      title: spec.title,
      categoryId,
      slug: spec.slug,
    });
    await authoring.update(actor, course.id, {
      summary: spec.summary,
      description: spec.description,
      level: spec.level,
      estimatedMinutes: spec.minutes,
      outcomes: spec.outcomes,
      prerequisites: spec.prerequisites ?? [],
      keywords: spec.keywords ?? [],
      featuredRank: spec.featuredRank ?? null,
    });
    for (const moduleSpec of spec.modules) {
      course = await authoring.createModule(actor, course.id, {
        title: moduleSpec.title,
        description: moduleSpec.description,
      });
      const moduleId = course.modules.at(-1)!.id;
      for (const lessonSpec of moduleSpec.lessons) {
        course = await authoring.createLesson(actor, moduleId, {
          title: lessonSpec.title,
          type: lessonSpec.type ?? 'TEXT',
        });
        const lessonId = course.modules.at(-1)!.lessons.at(-1)!.id;
        await authoring.updateLesson(actor, lessonId, {
          estimatedMinutes: lessonSpec.minutes,
          objectives: lessonSpec.objectives ?? [],
          content: { schemaVersion: LESSON_CONTENT_SCHEMA_VERSION, blocks: lessonSpec.blocks },
        });
        for (const resource of lessonSpec.resources ?? []) {
          await authoring.createResource(actor, lessonId, {
            type: resource.type,
            title: resource.title,
            externalUrl: resource.url,
          });
        }
      }
    }
    await authoring.publish(actor, course.id);
    created += 1;
  }
  return created;
}
