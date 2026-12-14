import { type FormEvent, useState } from 'react';
import { api, type CohortEnrollmentsResponse } from '../api';
import { type Identity, isStaff } from '../auth';
import {
  EmptyCard,
  EnrollmentBadge,
  ErrorCard,
  Loading,
} from '../components/Feedback';
import { Field } from '../components/Field';
import { useAsync } from '../hooks';
import { navigate } from '../router';

const COHORT = /^coh_[0-9A-HJKMNP-TV-Z]{26}$/;
const ENROLLMENT = /^enr_[0-9A-HJKMNP-TV-Z]{26}$/;

export function AdminPage({ identity }: { identity: Identity }) {
  const [cohortId, setCohortId] = useState('');
  const [limit, setLimit] = useState(20);
  const [query, setQuery] = useState<{
    cohortId: string;
    limit: number;
  } | null>(null);
  const [lookup, setLookup] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!isStaff(identity.role)) {
    return (
      <EmptyCard title="Staff console">
        This console is for instructors and admins. Switch the role in the dev
        bar to explore it locally; in production your Clerk role decides.
      </EmptyCard>
    );
  }

  const loadRoster = (event: FormEvent) => {
    event.preventDefault();
    if (!COHORT.test(cohortId)) {
      setError('Use a cohort id like coh_01JABCDEFGHJKMNPQRSTVWXYZ0.');
      return;
    }
    setError(null);
    setQuery({ cohortId, limit });
  };
  const openEnrollment = (event: FormEvent) => {
    event.preventDefault();
    if (!ENROLLMENT.test(lookup)) {
      setError('Use an enrollment id like enr_01JABCDEFGHJKMNPQRSTVWXYZ4.');
      return;
    }
    setError(null);
    navigate(`/admin/enrollments/${lookup}`);
  };

  return (
    <div className="stack">
      <h1>Staff console</h1>
      <p className="muted">
        Review a cohort roster or open a specific enrollment. Every action is
        scoped by the database row-level policies.
      </p>
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="grid">
        <section className="card" aria-labelledby="roster-heading">
          <h2 id="roster-heading">Cohort roster</h2>
          <form className="form" onSubmit={loadRoster}>
            <Field label="Cohort id">
              {(props) => (
                <input
                  {...props}
                  value={cohortId}
                  onChange={(event) => setCohortId(event.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="coh_…"
                />
              )}
            </Field>
            <Field label="Rows">
              {(props) => (
                <select
                  {...props}
                  value={limit}
                  onChange={(event) => setLimit(Number(event.target.value))}
                >
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              )}
            </Field>
            <button type="submit" className="button">
              Load roster
            </button>
          </form>
          {query ? (
            <Roster
              identity={identity}
              cohortId={query.cohortId}
              limit={query.limit}
            />
          ) : null}
        </section>
        <section className="card" aria-labelledby="lookup-heading">
          <h2 id="lookup-heading">Open an enrollment</h2>
          <form className="form" onSubmit={openEnrollment}>
            <Field label="Enrollment id">
              {(props) => (
                <input
                  {...props}
                  value={lookup}
                  onChange={(event) => setLookup(event.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="enr_…"
                />
              )}
            </Field>
            <button type="submit" className="button">
              Open
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}

function Roster({
  identity,
  cohortId,
  limit,
}: {
  identity: Identity;
  cohortId: string;
  limit: number;
}) {
  const { state, reload } = useAsync(
    `${identity.userId}:${identity.role}:${cohortId}:${limit}`,
    (signal) => api.listCohortEnrollments(identity, cohortId, limit, signal),
  );
  if (state.status === 'loading')
    return <Loading label="Loading the cohort roster" />;
  if (state.status === 'error')
    return (
      <ErrorCard
        title="We could not load the roster"
        error={state.error}
        onRetry={reload}
      />
    );
  const roster: CohortEnrollmentsResponse = state.data;
  if (roster.items.length === 0)
    return (
      <p className="muted" role="status">
        No enrollment is visible for this cohort.
      </p>
    );
  return (
    <>
      <table className="table">
        <caption className="sr-only">Enrollments in cohort {cohortId}</caption>
        <thead>
          <tr>
            <th scope="col">Student</th>
            <th scope="col">State</th>
            <th scope="col">Started</th>
            <th scope="col">
              <span className="sr-only">Open</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {roster.items.map((item) => (
            <tr key={item.id}>
              <td>
                <code>{item.studentId}</code>
              </td>
              <td>
                <EnrollmentBadge state={item.state} />
              </td>
              <td>
                <time dateTime={item.startedAt}>
                  {new Date(item.startedAt).toLocaleDateString('en-US')}
                </time>
              </td>
              <td>
                <a href={`#/admin/enrollments/${item.id}`}>Open</a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {roster.hasMore ? (
        <p className="muted small" role="status">
          More rows exist. Increase the limit or narrow the cohort.
        </p>
      ) : null}
    </>
  );
}
