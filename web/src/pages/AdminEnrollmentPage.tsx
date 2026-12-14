import { type FormEvent, useCallback, useState } from 'react';
import {
  type AssessmentRecorded,
  api,
  type GateApproved,
  type MissionProgress,
  newIdempotencyKey,
} from '../api';
import { type Identity, isStaff } from '../auth';
import { CertificateAction } from '../components/CertificateAction';
import { EmptyCard, ErrorCard, Loading, Notice } from '../components/Feedback';
import { Field } from '../components/Field';
import { ProgressSummary } from '../components/ProgressSummary';
import { useAsync } from '../hooks';

const EVIDENCE = /^evd_[0-9A-HJKMNP-TV-Z]{26}$/;
const ASSESSMENT = /^asm_[0-9A-HJKMNP-TV-Z]{26}$/;

export function AdminEnrollmentPage({
  identity,
  enrollmentId,
}: {
  identity: Identity;
  enrollmentId: string;
}) {
  const load = useCallback(
    (signal: AbortSignal) => api.getProgress(identity, enrollmentId, signal),
    [identity, enrollmentId],
  );
  const { state, reload } = useAsync(
    `${identity.userId}:${identity.role}:${enrollmentId}`,
    load,
  );

  if (!isStaff(identity.role)) {
    return (
      <EmptyCard title="Staff only">
        Switch to an instructor or admin in the dev bar to open the console.
      </EmptyCard>
    );
  }
  if (state.status === 'loading')
    return <Loading label="Loading the enrollment" />;
  if (state.status === 'error')
    return (
      <ErrorCard
        title="We could not load the enrollment"
        error={state.error}
        onRetry={reload}
      />
    );

  return (
    <div className="stack">
      <p className="crumbs">
        <a href="#/admin">Staff console</a> / <code>{enrollmentId}</code>
      </p>
      <ProgressSummary data={state.data} />
      <CertificateAction
        identity={identity}
        data={state.data}
        onIssued={reload}
      />
      <div className="grid">
        <AssessmentCard identity={identity} onDone={reload} />
        <GateCard
          identity={identity}
          enrollmentId={enrollmentId}
          missions={state.data.progress.missions}
          onDone={reload}
        />
      </div>
    </div>
  );
}

function AssessmentCard({
  identity,
  onDone,
}: {
  identity: Identity;
  onDone: () => void;
}) {
  const [evidenceId, setEvidenceId] = useState('');
  const [verdict, setVerdict] = useState<'Approved' | 'Rejected'>('Approved');
  const [rubricVersion, setRubricVersion] = useState('v1');
  const [rationale, setRationale] = useState('');
  const [key, setKey] = useState(newIdempotencyKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AssessmentRecorded | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!EVIDENCE.test(evidenceId)) {
      setError('Use an evidence id like evd_01JABCDEFGHJKMNPQRSTVWXYZ1.');
      return;
    }
    if (rationale.trim().length < 20) {
      setError('Write a rationale of at least 20 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setResult(
        await api.assessEvidence(
          identity,
          evidenceId,
          { verdict, rubricVersion, rationale: rationale.trim() },
          key,
        ),
      );
      setKey(newIdempotencyKey());
      setEvidenceId('');
      setRationale('');
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unexpected error.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="assess-heading">
      <h2 id="assess-heading">Assess evidence</h2>
      <form className="form" onSubmit={submit} noValidate>
        <Field label="Evidence id">
          {(props) => (
            <input
              {...props}
              value={evidenceId}
              onChange={(event) => setEvidenceId(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="evd_…"
            />
          )}
        </Field>
        <Field label="Verdict">
          {(props) => (
            <select
              {...props}
              value={verdict}
              onChange={(event) =>
                setVerdict(event.target.value as 'Approved' | 'Rejected')
              }
            >
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected</option>
            </select>
          )}
        </Field>
        <Field label="Rubric version">
          {(props) => (
            <input
              {...props}
              value={rubricVersion}
              onChange={(event) => setRubricVersion(event.target.value)}
              autoComplete="off"
            />
          )}
        </Field>
        <Field
          label="Rationale"
          hint="Why this verdict. It is stored with the assessment."
        >
          {(props) => (
            <textarea
              {...props}
              rows={4}
              value={rationale}
              onChange={(event) => setRationale(event.target.value)}
            />
          )}
        </Field>
        {error ? <Notice tone="error">{error}</Notice> : null}
        {result ? (
          <Notice tone="success">
            Assessment <code>{result.id}</code> recorded as {result.verdict}.
          </Notice>
        ) : null}
        <button
          type="submit"
          className="button"
          disabled={busy}
          aria-busy={busy}
        >
          {busy ? 'Recording…' : 'Record assessment'}
        </button>
      </form>
    </section>
  );
}

function GateCard({
  identity,
  enrollmentId,
  missions,
  onDone,
}: {
  identity: Identity;
  enrollmentId: string;
  missions: MissionProgress[];
  onDone: () => void;
}) {
  const [missionId, setMissionId] = useState('');
  const [assessmentId, setAssessmentId] = useState('');
  const [key, setKey] = useState(newIdempotencyKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GateApproved | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!missionId) {
      setError('Choose a mission.');
      return;
    }
    if (!ASSESSMENT.test(assessmentId)) {
      setError('Use an assessment id like asm_01JABCDEFGHJKMNPQRSTVWXYZ1.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setResult(
        await api.approveGate(
          identity,
          enrollmentId,
          missionId,
          assessmentId,
          key,
        ),
      );
      setKey(newIdempotencyKey());
      setAssessmentId('');
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unexpected error.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="gate-heading">
      <h2 id="gate-heading">Approve a gate</h2>
      <form className="form" onSubmit={submit} noValidate>
        <Field label="Mission">
          {(props) => (
            <select
              {...props}
              value={missionId}
              onChange={(event) => setMissionId(event.target.value)}
            >
              <option value="">Choose…</option>
              {missions.map((mission) => (
                <option key={mission.missionId} value={mission.missionId}>
                  {mission.code} · {mission.title} ({mission.gateState})
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label="Assessment id"
          hint="The approved assessment recorded for the evidence."
        >
          {(props) => (
            <input
              {...props}
              value={assessmentId}
              onChange={(event) => setAssessmentId(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="asm_…"
            />
          )}
        </Field>
        {error ? <Notice tone="error">{error}</Notice> : null}
        {result ? (
          <Notice tone="success">
            Gate approved at{' '}
            {new Date(result.verifiedAt).toLocaleString('en-US')}.
            {result.certificateId ? (
              <>
                {' '}
                Certificate <code>{result.certificateId}</code> issued.
              </>
            ) : null}
          </Notice>
        ) : null}
        <button
          type="submit"
          className="button"
          disabled={busy}
          aria-busy={busy}
        >
          {busy ? 'Approving…' : 'Approve gate'}
        </button>
      </form>
    </section>
  );
}
