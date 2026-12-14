import { type FormEvent, useCallback, useState } from 'react';
import {
  api,
  type EvidenceSubmitted,
  type MissionProgress,
  newIdempotencyKey,
} from '../api';
import type { Identity } from '../auth';
import {
  EmptyCard,
  ErrorCard,
  GateBadge,
  Loading,
  Notice,
} from '../components/Feedback';
import { Field } from '../components/Field';
import { useAsync } from '../hooks';

const ENROLLMENT_KEY = 'core.enrollmentId';

interface Draft {
  commit: string;
  artifact: string;
  summary: string;
  confidence: 1 | 2 | 3;
}

const EMPTY_DRAFT: Draft = {
  commit: '',
  artifact: '',
  summary: '',
  confidence: 2,
};

function validate(draft: Draft): Partial<Record<keyof Draft, string>> {
  const errors: Partial<Record<keyof Draft, string>> = {};
  if (draft.commit.trim().length < 4 || draft.commit.length > 100)
    errors.commit = 'Use the commit hash (4-100 characters).';
  if (draft.artifact.length > 300)
    errors.artifact = 'Keep the artifact path under 300 characters.';
  const summary = draft.summary.trim();
  if (summary.length < 25)
    errors.summary =
      'Explain what you did and how it was verified (at least 25 characters).';
  if (draft.summary.length > 2000)
    errors.summary = 'Keep the summary under 2000 characters.';
  return errors;
}

/**
 * Submit evidence for one mission. The flow is evidence -> staff assessment ->
 * gate approval -> certificate; the page states each step so nobody is lost.
 */
export function MissionPage({
  identity,
  missionId,
}: {
  identity: Identity;
  missionId: string;
}) {
  const enrollmentId = sessionStorage.getItem(ENROLLMENT_KEY);
  const load = useCallback(
    (signal: AbortSignal) =>
      enrollmentId
        ? api.getProgress(identity, enrollmentId, signal)
        : Promise.reject(new Error('Connect an enrollment first.')),
    [identity, enrollmentId],
  );
  const { state, reload } = useAsync(
    `${identity.userId}:${identity.role}:${enrollmentId ?? 'none'}:${missionId}`,
    load,
  );
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>(
    {},
  );
  const [key, setKey] = useState(newIdempotencyKey);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState<EvidenceSubmitted | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  if (!enrollmentId) {
    return (
      <EmptyCard title="Connect an enrollment first">
        Your mission belongs to an enrollment. Open one from{' '}
        <a href="#/">My learning</a>.
      </EmptyCard>
    );
  }
  if (state.status === 'loading')
    return <Loading label="Loading the mission" />;
  if (state.status === 'error')
    return (
      <ErrorCard
        title="We could not load the mission"
        error={state.error}
        onRetry={reload}
      />
    );

  const mission: MissionProgress | undefined =
    state.data.progress.missions.find((item) => item.missionId === missionId);
  if (!mission) {
    return (
      <EmptyCard title="Mission not found">
        It may not be published for your content version. Return to{' '}
        <a href="#/">your progress</a>.
      </EmptyCard>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = validate(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setFailure(null);
    try {
      const result = await api.submitEvidence(
        identity,
        {
          enrollmentId,
          missionId,
          commit: draft.commit.trim(),
          artifact: draft.artifact.trim(),
          summary: draft.summary.trim(),
          confidence: draft.confidence,
        },
        key,
      );
      setSubmitted(result);
      setDraft(EMPTY_DRAFT);
      setKey(newIdempotencyKey());
      reload();
    } catch (cause) {
      // Keep the key so a retry replays the same submission.
      setFailure(cause instanceof Error ? cause.message : 'Unexpected error.');
    } finally {
      setBusy(false);
    }
  };

  const approved = mission.gateState === 'Approved';
  return (
    <div className="stack">
      <p className="crumbs">
        <a href="#/">My learning</a> / Mission {mission.code}
      </p>
      <header className="page-head">
        <div>
          <h1>{mission.title}</h1>
          <p className="muted">
            Tier {mission.tier} · Mission {mission.code}
          </p>
        </div>
        <GateBadge state={mission.gateState} />
      </header>

      <section className="card" aria-labelledby="flow-heading">
        <h2 id="flow-heading">How a mission is approved</h2>
        <ol className="steps">
          <li>You submit evidence (this form).</li>
          <li>An instructor assesses the evidence.</li>
          <li>The gate is approved and your progress updates.</li>
          <li>
            When every mandatory gate is approved, you request the certificate.
          </li>
        </ol>
      </section>

      {submitted ? (
        <Notice tone="success">
          Evidence submitted: <code>{submitted.id}</code> (version{' '}
          {submitted.version}). Keep this id: staff need it to assess you.
        </Notice>
      ) : null}
      {failure ? <Notice tone="error">{failure}</Notice> : null}

      {approved ? (
        <EmptyCard title="This mission is already approved">
          Nothing else to submit. Continue with your other missions.
        </EmptyCard>
      ) : (
        <section className="card" aria-labelledby="evidence-heading">
          <h2 id="evidence-heading">Submit evidence</h2>
          <form className="form" onSubmit={submit} noValidate>
            <Field
              label="Commit"
              hint="The commit that contains your work."
              error={errors.commit}
            >
              {(props) => (
                <input
                  {...props}
                  value={draft.commit}
                  onChange={(event) =>
                    setDraft({ ...draft, commit: event.target.value })
                  }
                  autoComplete="off"
                  spellCheck={false}
                />
              )}
            </Field>
            <Field
              label="Artifact"
              hint="Optional path or link to the deliverable."
              error={errors.artifact}
            >
              {(props) => (
                <input
                  {...props}
                  value={draft.artifact}
                  onChange={(event) =>
                    setDraft({ ...draft, artifact: event.target.value })
                  }
                  autoComplete="off"
                  spellCheck={false}
                />
              )}
            </Field>
            <Field
              label="Summary"
              hint="What you did, how you verified it, and what the reviewer should check."
              error={errors.summary}
            >
              {(props) => (
                <textarea
                  {...props}
                  rows={6}
                  value={draft.summary}
                  onChange={(event) =>
                    setDraft({ ...draft, summary: event.target.value })
                  }
                />
              )}
            </Field>
            <Field
              label="Confidence"
              hint="Your own confidence in the submission."
            >
              {(props) => (
                <select
                  {...props}
                  value={draft.confidence}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      confidence: Number(event.target.value) as 1 | 2 | 3,
                    })
                  }
                >
                  <option value={1}>1 · Low</option>
                  <option value={2}>2 · Medium</option>
                  <option value={3}>3 · High</option>
                </select>
              )}
            </Field>
            <button
              type="submit"
              className="button"
              disabled={busy}
              aria-busy={busy}
            >
              {busy ? 'Submitting…' : 'Submit evidence'}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
