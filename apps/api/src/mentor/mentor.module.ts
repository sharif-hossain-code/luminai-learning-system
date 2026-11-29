import { Module } from '@nestjs/common';
import { LearningModule } from '../learning/learning.module.js';
import { MentorChatService } from './mentor-chat.service.js';
import { MentorController } from './mentor.controller.js';
import { MentorService } from './mentor.service.js';

/** The AI mentor (MentorModule in the plan): profile, conversations and streamed replies. */
@Module({
  imports: [LearningModule],
  controllers: [MentorController],
  providers: [MentorService, MentorChatService],
})
export class MentorModule {}
