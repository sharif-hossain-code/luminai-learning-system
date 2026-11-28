import { Module } from '@nestjs/common';
import { LearningModule } from '../learning/learning.module.js';
import { AssessmentsController } from './assessments.controller.js';
import { AssessmentsService } from './assessments.service.js';
import { AI_PROVIDER, type AiProvider } from '../ai/ai-provider.js';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { AiWritingFeedbackProvider } from './ai-writing-feedback.js';
import {
  MockWritingFeedbackProvider,
  WRITING_FEEDBACK_PROVIDER,
  type WritingFeedbackProvider,
} from './writing-feedback.js';

/**
 * Taking assessments: attempts, answers, scoring and feedback (AssessmentModule in
 * the plan). Authoring lives with the course studio in CoursesModule.
 */
@Module({
  imports: [LearningModule],
  controllers: [AssessmentsController],
  providers: [
    AssessmentsService,
    {
      // The built-in practice checker with the mock AI provider; the real model otherwise.
      provide: WRITING_FEEDBACK_PROVIDER,
      inject: [APP_CONFIG, AI_PROVIDER],
      useFactory: (config: AppConfig, ai: AiProvider): WritingFeedbackProvider =>
        config.AI_PROVIDER === 'mock'
          ? new MockWritingFeedbackProvider()
          : new AiWritingFeedbackProvider(ai, config.AI_FEEDBACK_TIMEOUT_MS),
    },
  ],
})
export class AssessmentsModule {}
