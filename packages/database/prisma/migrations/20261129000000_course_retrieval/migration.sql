-- Course retrieval (Phase 7): pgvector, content indexes and chunks.
-- See docs/architecture/course-retrieval.md and ADR-008.

-- pgvector ships with the pgvector/pgvector Postgres image (docker-compose.yml, CI).
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateEnum
CREATE TYPE "content_index_status" AS ENUM ('PENDING', 'INDEXING', 'READY', 'PARTIAL', 'FAILED');

-- AlterTable
ALTER TABLE "ai_messages" ADD COLUMN     "grounded" BOOLEAN,
ADD COLUMN     "sources" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "content_indexes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "course_id" UUID NOT NULL,
    "course_version_id" UUID NOT NULL,
    "embedding_key" TEXT NOT NULL,
    "chunker_version" TEXT NOT NULL,
    "status" "content_index_status" NOT NULL DEFAULT 'PENDING',
    "chunk_count" INTEGER NOT NULL DEFAULT 0,
    "embedded_count" INTEGER NOT NULL DEFAULT 0,
    "error_code" TEXT,
    "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),
    "duration_ms" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "content_indexes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "content_chunks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "index_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "course_version_id" UUID NOT NULL,
    "module_id" UUID,
    "lesson_id" UUID,
    "module_number" INTEGER,
    "lesson_number" INTEGER,
    "position" INTEGER NOT NULL,
    "course_title" TEXT NOT NULL,
    "module_title" TEXT,
    "lesson_title" TEXT,
    "section_title" TEXT,
    "content" TEXT NOT NULL,
    "content_hash" TEXT NOT NULL,
    "embedding" vector,
    "search_vector" tsvector,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "content_indexes_course_id_idx" ON "content_indexes"("course_id");

-- CreateIndex
CREATE UNIQUE INDEX "content_indexes_course_version_id_embedding_key_chunker_ver_key" ON "content_indexes"("course_version_id", "embedding_key", "chunker_version");

-- CreateIndex
CREATE INDEX "content_chunks_index_id_lesson_id_idx" ON "content_chunks"("index_id", "lesson_id");

-- CreateIndex
CREATE INDEX "content_chunks_search_vector_idx" ON "content_chunks" USING GIN ("search_vector");

-- AddForeignKey
ALTER TABLE "content_indexes" ADD CONSTRAINT "content_indexes_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_indexes" ADD CONSTRAINT "content_indexes_course_version_id_fkey" FOREIGN KEY ("course_version_id") REFERENCES "course_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "content_chunks" ADD CONSTRAINT "content_chunks_index_id_fkey" FOREIGN KEY ("index_id") REFERENCES "content_indexes"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Full-text search over chunks (titles weighted above text), filled by a trigger
-- like course_versions (a generated column confuses Prisma's schema diff).
CREATE FUNCTION "content_chunks_search_vector_fill"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."search_vector" :=
    setweight(to_tsvector('english', coalesce(NEW."lesson_title", '') || ' ' || coalesce(NEW."section_title", '')), 'A') ||
    setweight(to_tsvector('english', coalesce(NEW."content", '')), 'B');
  RETURN NEW;
END;
$$;

CREATE TRIGGER "content_chunks_search_vector_fill"
  BEFORE INSERT OR UPDATE OF "lesson_title", "section_title", "content" ON "content_chunks"
  FOR EACH ROW EXECUTE FUNCTION "content_chunks_search_vector_fill"();

-- Retrieval always filters by index (one course version) first, then ranks the few
-- hundred chunks in scope exactly. No approximate (HNSW/IVFFlat) index yet: see ADR-008
-- for the measurements and when to add one.
