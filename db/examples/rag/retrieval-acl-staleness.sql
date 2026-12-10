-- RAG mechanics demo: ACL isolation and automatic staleness invalidation with pgvector.
-- Runs in a scratch schema; safe to re-run.

CREATE EXTENSION IF NOT EXISTS vector;

DROP SCHEMA IF EXISTS rag_demo CASCADE;
CREATE SCHEMA rag_demo;

CREATE TABLE rag_demo.sources (
  source_id    text PRIMARY KEY,
  content_hash text NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rag_demo.chunks (
  id             bigserial PRIMARY KEY,
  source_id      text NOT NULL REFERENCES rag_demo.sources (source_id) ON DELETE CASCADE,
  content_hash   text NOT NULL,
  acl_tenant_id  text NOT NULL,
  acl_course_id  text NOT NULL,
  content        text NOT NULL,
  embedding      vector(3) NOT NULL,
  superseded_at  timestamptz,
  expires_at     timestamptz NOT NULL DEFAULT now() + interval '90 days'
);

-- Tenant A corpus
INSERT INTO rag_demo.sources (source_id, content_hash)
SELECT 'doc-' || n, 'h' || n FROM generate_series(1, 1000) AS n;

INSERT INTO rag_demo.chunks (source_id, content_hash, acl_tenant_id, acl_course_id, content, embedding)
SELECT 'doc-' || n, 'h' || n, 'tenant-a', 'course-1', 'Tenant A document ' || n,
       ARRAY[random(), random(), random()]::vector
FROM generate_series(1, 1000) AS n;

-- Tenant B holds the closest vector to the query
INSERT INTO rag_demo.sources (source_id, content_hash) VALUES ('doc-secret', 'h-secret');
INSERT INTO rag_demo.chunks (source_id, content_hash, acl_tenant_id, acl_course_id, content, embedding)
VALUES ('doc-secret', 'h-secret', 'tenant-b', 'course-9', 'Tenant B secret', '[1,0,0]');

CREATE INDEX ix_rag_embedding ON rag_demo.chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX ix_rag_acl ON rag_demo.chunks (acl_tenant_id, acl_course_id);

-- Automatic invalidation: when a source hash changes, its old chunks are superseded.
CREATE FUNCTION rag_demo.supersede_stale_chunks() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.content_hash IS DISTINCT FROM OLD.content_hash THEN
    UPDATE rag_demo.chunks
       SET superseded_at = now()
     WHERE source_id = NEW.source_id
       AND content_hash <> NEW.content_hash
       AND superseded_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_supersede_stale_chunks
  AFTER UPDATE OF content_hash ON rag_demo.sources
  FOR EACH ROW EXECUTE FUNCTION rag_demo.supersede_stale_chunks();

-- 1. UNSAFE: retrieve first, filter later -> leaks tenant B
SELECT 'unsafe' AS mode, id, acl_tenant_id, content
FROM (
  SELECT * FROM rag_demo.chunks
  WHERE superseded_at IS NULL AND expires_at > now()
  ORDER BY embedding <=> '[1,0,0]'
  LIMIT 1
) top1;

-- 2. SAFE: ACL in WHERE -> tenant B is never returned
SELECT 'safe' AS mode, id, acl_tenant_id, content,
       round((embedding <=> '[1,0,0]')::numeric, 3) AS distance
FROM rag_demo.chunks
WHERE acl_tenant_id = 'tenant-a' AND acl_course_id = 'course-1'
  AND superseded_at IS NULL AND expires_at > now()
ORDER BY embedding <=> '[1,0,0]'
LIMIT 3;

-- 3. STALENESS: source hash changes -> old chunks superseded automatically by trigger
UPDATE rag_demo.sources SET content_hash = 'h1-new', updated_at = now() WHERE source_id = 'doc-1';

INSERT INTO rag_demo.chunks (source_id, content_hash, acl_tenant_id, acl_course_id, content, embedding)
VALUES ('doc-1', 'h1-new', 'tenant-a', 'course-1', 'Tenant A document 1 (updated)', '[0.5,0.5,0]');

SELECT 'after-refresh' AS mode, source_id, content_hash, superseded_at IS NULL AS is_current
FROM rag_demo.chunks
WHERE source_id = 'doc-1'
ORDER BY id;
