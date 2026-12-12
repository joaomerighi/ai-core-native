# Canonical Examples

Good and bad examples that define the style of this repository. When in doubt, copy the
*shape*, not the code.

## 1. Canonical Domain Function

`src/domain/progress.ts`:

```ts
export function progressPercent(approved: number, mandatory: number): number {
  if (mandatory <= 0) return 100;
  const bounded = Math.min(Math.max(approved, 0), mandatory);
  return Math.max(0, Math.min(100, Math.floor((bounded * 100) / mandatory)));
}
```

Why it is canonical:

- Pure function, no I/O, no framework.
- Total: handles zero, negative and inconsistent inputs.
- Enforces INV-11 (0..100) and INV-12 (monotonic) by construction.

## 2. Canonical Contract

`src/contracts/enrollment.ts`:

```ts
export const CreateEnrollmentRequest = z
  .object({ cohortId: CohortId })
  .strict();
```

Why it is canonical:

- Strict: unknown fields are rejected, so clients cannot forge server fields.
- The schema is the type (`z.infer`), not a duplicated interface.
- IDs are branded and validated.

## 3. Canonical Test

`tests/progress.test.ts`:

```ts
it('never decreases when an approved gate is added', () => {
  fc.assert(
    fc.property(fc.nat(100), fc.integer({ min: 1, max: 200 }), (approved, mandatory) => {
      return progressPercent(approved + 1, mandatory) >= progressPercent(approved, mandatory);
    }),
  );
});
```

Why it is canonical:

- The test names the invariant, not the implementation.
- Property-based for range and monotonicity; example-based for exact values.

## 4. Anti-Examples (never do)

```ts
// ✗ Trusting client-provided identity or state
const studentId = req.body.studentId;
const state = req.body.state;

// ✗ Storing a derived value
await db.update(enrollments).set({ percent: 26 });

// ✗ Business rule inside a component
if (user.plan === 'pro') { await fetch('/api/refund'); }

// ✗ Approving a gate without evidence
if (llmSaysOk) gate.status = 'Approved';

// ✗ Logging sensitive data
console.log({ token, email, summary });
```

## 5. Planned Canonical API Route (when the API scaffold exists)

```ts
app.post('/v1/enrollments', authMiddleware, async (c) => {
  const body = CreateEnrollmentRequest.parse(await c.req.json()); // boundary validation
  const studentId = c.get('user').studentId;                        // never from the body
  const result = await enrollmentService.create({ studentId, cohortId: body.cohortId });
  return c.json(result, result.replayed ? 200 : 201);
});
```

Rules it will demonstrate: validate at the boundary, derive identity from the token,
delegate to a domain service, choose the status from the outcome.
