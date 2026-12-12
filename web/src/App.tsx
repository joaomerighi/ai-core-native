import { ProgressPage } from './pages/ProgressPage';

export function App() {
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <span className="brand">Core AI-Native</span>
        <span className="topbar__meta">Student workspace</span>
      </header>
      <main id="main" className="page" tabIndex={-1}>
        <ProgressPage />
      </main>
    </>
  );
}
