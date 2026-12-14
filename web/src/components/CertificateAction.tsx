import { useState } from 'react';
import {
  api,
  type Certificate,
  newIdempotencyKey,
  type ProgressResponse,
} from '../api';
import type { Identity } from '../auth';
import { Notice } from './Feedback';

/** Requests the certificate once every mandatory gate is approved. */
export function CertificateAction({
  identity,
  data,
  onIssued,
}: {
  identity: Identity;
  data: ProgressResponse;
  onIssued: () => void;
}) {
  const [key, setKey] = useState(newIdempotencyKey);
  const [busy, setBusy] = useState(false);
  const [certificate, setCertificate] = useState<Certificate | null>(null);
  const [error, setError] = useState<string | null>(null);

  const complete =
    data.progress.mandatoryGates > 0 &&
    data.progress.approvedGates === data.progress.mandatoryGates;
  const closed = data.state === 'Cancelled' || data.state === 'Expired';

  const issue = async () => {
    setBusy(true);
    setError(null);
    try {
      setCertificate(
        await api.issueCertificate(identity, data.enrollmentId, key),
      );
      setKey(newIdempotencyKey());
      onIssued();
    } catch (cause) {
      // Keep the key: a retry must replay, not duplicate.
      setError(cause instanceof Error ? cause.message : 'Unexpected error.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="certificate-heading">
      <h2 id="certificate-heading">Certificate</h2>
      {certificate ? (
        <Notice tone="success">
          Certificate issued: <code>{certificate.id}</code> on{' '}
          {new Date(certificate.issuedAt).toLocaleDateString('en-US')}.
        </Notice>
      ) : data.state === 'Completed' ? (
        <p className="muted">This enrollment is complete.</p>
      ) : closed ? (
        <p className="muted">A closed enrollment cannot issue a certificate.</p>
      ) : complete ? (
        <>
          <p>
            All mandatory gates are approved. You can request your certificate.
          </p>
          <button
            type="button"
            className="button"
            onClick={issue}
            disabled={busy}
            aria-busy={busy}
          >
            {busy ? 'Requesting…' : 'Request certificate'}
          </button>
        </>
      ) : (
        <p className="muted">
          {data.progress.approvedGates} of {data.progress.mandatoryGates}{' '}
          mandatory gates approved. The certificate unlocks when all are
          approved.
        </p>
      )}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </section>
  );
}
