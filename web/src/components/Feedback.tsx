import type { ReactNode } from 'react';
import type { EnrollmentState, GateState } from '../api';

export function Notice({
  tone,
  children,
}: {
  tone: 'error' | 'success' | 'info';
  children: ReactNode;
}) {
  return (
    <p
      className={`notice notice--${tone}`}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      {children}
    </p>
  );
}

const GATE_LABEL: Record<GateState, string> = {
  Locked: 'Locked',
  Available: 'Available',
  UnderVerification: 'Under review',
  Approved: 'Approved',
  Failed: 'Needs revision',
};

export function GateBadge({ state }: { state: GateState }) {
  return (
    <span className="badge" data-state={state}>
      <span className="badge__dot" aria-hidden="true" />
      {GATE_LABEL[state]}
    </span>
  );
}

const ENROLLMENT_LABEL: Record<EnrollmentState, string> = {
  Active: 'Active',
  AwaitingCertification: 'Awaiting certification',
  Completed: 'Completed',
  Cancelled: 'Cancelled',
  Expired: 'Expired',
};

export function EnrollmentBadge({ state }: { state: EnrollmentState }) {
  return (
    <span className="badge badge--state" data-state={state}>
      {ENROLLMENT_LABEL[state]}
    </span>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="card" role="status" aria-busy="true" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="skeleton skeleton--title" />
      <div className="skeleton skeleton--bar" />
      <div className="skeleton skeleton--row" />
    </div>
  );
}

export function ErrorCard({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: Error;
  onRetry?: () => void;
}) {
  return (
    <div className="card card--message">
      <h1>{title}</h1>
      <Notice tone="error">{error.message}</Notice>
      {onRetry ? (
        <button type="button" className="button" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function EmptyCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="card card--message">
      <h1>{title}</h1>
      <p className="muted">{children}</p>
    </div>
  );
}
