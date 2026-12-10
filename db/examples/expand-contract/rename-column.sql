-- Expand & Contract demo: rename evidence.summary -> learner_summary.
-- Runs in a scratch schema and is safe to re-run.

DROP SCHEMA IF EXISTS ec_demo CASCADE;
CREATE SCHEMA ec_demo;

-- Baseline: v1 of the application
CREATE TABLE ec_demo.evidence (
  id serial PRIMARY KEY,
  summary text NOT NULL
);
INSERT INTO ec_demo.evidence (summary) VALUES ('first'), ('second'), ('third');

SELECT 'old-app' AS reader, id, summary FROM ec_demo.evidence ORDER BY id;

-- 1. EXPAND: add the new column, relax the old one, keep at least one populated
ALTER TABLE ec_demo.evidence ADD COLUMN learner_summary text;
ALTER TABLE ec_demo.evidence ALTER COLUMN summary DROP NOT NULL;
ALTER TABLE ec_demo.evidence
  ADD CONSTRAINT evidence_at_least_one
  CHECK (summary IS NOT NULL OR learner_summary IS NOT NULL);

-- 2. DUAL WRITE: the application writes both columns
INSERT INTO ec_demo.evidence (summary, learner_summary) VALUES ('fourth', 'fourth');

-- 3. BACKFILL (batched and throttled in production)
UPDATE ec_demo.evidence
SET learner_summary = summary
WHERE learner_summary IS NULL;

-- The old reader still works
SELECT 'old-app' AS reader, id, summary FROM ec_demo.evidence ORDER BY id;

-- 4. SWITCH READS: the new application reads the new column
SELECT 'new-app' AS reader, id, learner_summary FROM ec_demo.evidence ORDER BY id;

-- 5. STOP OLD WRITES: only after every old instance is gone
INSERT INTO ec_demo.evidence (learner_summary) VALUES ('fifth');
SELECT 'transition' AS reader, id, summary, learner_summary FROM ec_demo.evidence ORDER BY id;

-- 6. CONTRACT: drop the old column and its constraint
ALTER TABLE ec_demo.evidence DROP CONSTRAINT evidence_at_least_one;
ALTER TABLE ec_demo.evidence DROP COLUMN summary;

SELECT 'after-contract' AS reader, id, learner_summary FROM ec_demo.evidence ORDER BY id;
