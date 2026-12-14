import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { type Identity, loadIdentity, type Role, saveIdentity } from './auth';
import { AdminEnrollmentPage } from './pages/AdminEnrollmentPage';
import { AdminPage } from './pages/AdminPage';
import { HomePage } from './pages/HomePage';
import { MissionPage } from './pages/MissionPage';
import { navigate, useHashRoute } from './router';

const ROLES: Role[] = ['student', 'instructor', 'admin'];

function DevIdentity({
  identity,
  onChange,
}: {
  identity: Identity;
  onChange: (identity: Identity) => void;
}) {
  const [userId, setUserId] = useState(identity.userId);
  const [error, setError] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!/^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(userId)) {
      setError('Use a user id like usr_01JABCDEFGHJKMNPQRSTVWXYZ1.');
      return;
    }
    setError(null);
    onChange({ ...identity, userId });
  };
  return (
    <form
      className="devbar"
      onSubmit={submit}
      aria-label="Development identity"
    >
      <span className="devbar__tag">Dev mode</span>
      <label className="devbar__field">
        User
        <input
          value={userId}
          onChange={(event) => setUserId(event.target.value)}
          spellCheck={false}
          autoComplete="off"
        />
      </label>
      <label className="devbar__field">
        Role
        <select
          value={identity.role}
          onChange={(event) =>
            onChange({ ...identity, role: event.target.value as Role })
          }
        >
          {ROLES.map((role) => (
            <option key={role} value={role}>
              {role}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="button button--small">
        Apply
      </button>
      {error ? (
        <span className="devbar__error" role="alert">
          {error}
        </span>
      ) : null}
    </form>
  );
}

function NotFound() {
  return (
    <div className="card card--message">
      <h1>Page not found</h1>
      <p className="muted">Check the address or go back to your dashboard.</p>
      <button type="button" className="button" onClick={() => navigate('/')}>
        Go to my learning
      </button>
    </div>
  );
}

export function App(): ReactNode {
  const [identity, setIdentity] = useState<Identity>(loadIdentity);
  const route = useHashRoute();
  const main = useRef<HTMLElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: focus follows the route
  useEffect(() => {
    // Move focus to the new content on navigation without stealing it on load.
    if (document.activeElement && document.activeElement !== document.body) {
      main.current?.focus();
    }
  }, [route.join('/')]);

  const changeIdentity = (next: Identity) => {
    saveIdentity(next);
    setIdentity(next);
  };

  let page: ReactNode;
  const [section, ...rest] = route;
  if (!section) page = <HomePage identity={identity} />;
  else if (section === 'missions' && rest[0])
    page = <MissionPage identity={identity} missionId={rest[0]} />;
  else if (section === 'admin' && rest[0] === 'enrollments' && rest[1])
    page = <AdminEnrollmentPage identity={identity} enrollmentId={rest[1]} />;
  else if (section === 'admin') page = <AdminPage identity={identity} />;
  else page = <NotFound />;

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <a className="brand" href="#/">
          Core AI-Native
        </a>
        <nav aria-label="Main">
          <ul className="nav">
            <li>
              <a href="#/">My learning</a>
            </li>
            {identity.role !== 'student' ? (
              <li>
                <a href="#/admin">Staff console</a>
              </li>
            ) : null}
          </ul>
        </nav>
      </header>
      <DevIdentity identity={identity} onChange={changeIdentity} />
      <main id="main" className="page" tabIndex={-1} ref={main}>
        {page}
      </main>
    </>
  );
}
