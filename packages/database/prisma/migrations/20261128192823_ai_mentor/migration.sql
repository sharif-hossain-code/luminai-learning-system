-- CreateEnum
CREATE TYPE "mentor_learning_style" AS ENUM ('BALANCED', 'STEP_BY_STEP', 'EXAMPLES_FIRST', 'BRIEF');

-- CreateEnum
CREATE TYPE "ai_conversation_context" AS ENUM ('GENERAL', 'COURSE', 'LESSON');

-- CreateEnum
CREATE TYPE "ai_message_role" AS ENUM ('USER', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "ai_message_status" AS ENUM ('STREAMING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ai_usage_kind" AS ENUM ('MENTOR_MESSAGE', 'WRITING_FEEDBACK');

-- CreateTable
CREATE TABLE "ai_mentors" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "display_name" TEXT NOT NULL DEFAULT 'Mentor',
    "learning_style" "mentor_learning_style" NOT NULL DEFAULT 'BALANCED',
    "settings" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ai_mentors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_conversations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "context_type" "ai_conversation_context" NOT NULL DEFAULT 'GENERAL',
    "course_id" UUID,
    "lesson_id" UUID,
    "lesson_title" TEXT,
    "last_message_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ai_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversation_id" UUID NOT NULL,
    "role" "ai_message_role" NOT NULL,
    "content" TEXT NOT NULL,
    "status" "ai_message_status" NOT NULL DEFAULT 'COMPLETED',
    "client_request_id" UUID,
    "reply_to_id" UUID,
    "provider" TEXT,
    "model" TEXT,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "latency_ms" INTEGER,
    "error_code" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "ai_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_usage_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "kind" "ai_usage_kind" NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT,
    "status" "ai_message_status" NOT NULL DEFAULT 'STREAMING',
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "latency_ms" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_mentors_user_id_key" ON "ai_mentors"("user_id");

-- CreateIndex
CREATE INDEX "ai_conversations_user_id_last_message_at_idx" ON "ai_conversations"("user_id", "last_message_at");

-- CreateIndex
CREATE INDEX "ai_conversations_user_id_lesson_id_idx" ON "ai_conversations"("user_id", "lesson_id");

-- CreateIndex
CREATE INDEX "ai_messages_conversation_id_created_at_idx" ON "ai_messages"("conversation_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_messages_conversation_id_client_request_id_key" ON "ai_messages"("conversation_id", "client_request_id");

-- CreateIndex
CREATE INDEX "ai_usage_events_user_id_kind_created_at_idx" ON "ai_usage_events"("user_id", "kind", "created_at");

-- AddForeignKey
ALTER TABLE "ai_mentors" ADD CONSTRAINT "ai_mentors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_conversations" ADD CONSTRAINT "ai_conversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_conversations" ADD CONSTRAINT "ai_conversations_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_reply_to_id_fkey" FOREIGN KEY ("reply_to_id") REFERENCES "ai_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage_events" ADD CONSTRAINT "ai_usage_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
