// k6 load profile for the enrollment API.
// Artifact: k6 is not installed in this environment. The executable check is `perf/load.ts`.
//
// Usage:
//   BASE_URL=http://127.0.0.1:8098 DEV_TOKEN=dev:usr_... ENROLLMENT_ID=enr_... k6 run perf/k6/enrollment.js

import { check, sleep } from 'k6';
import http from 'k6/http';

export const options = {
  scenarios: {
    progress: {
      executor: 'ramping-vus',
      startVUs: 1,
      stages: [
        { duration: '10s', target: 20 },
        { duration: '20s', target: 20 },
        { duration: '5s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<200', 'p(99)<400'],
  },
};

const BASE = __ENV.BASE_URL;
const TOKEN = __ENV.DEV_TOKEN;
const ENROLLMENT = __ENV.ENROLLMENT_ID;

export default function () {
  const response = http.get(`${BASE}/v1/enrollments/${ENROLLMENT}/progress`, {
    headers: { authorization: `Bearer ${TOKEN}` },
  });
  check(response, { 'status is 200': (r) => r.status === 200 });
  sleep(0.1);
}
