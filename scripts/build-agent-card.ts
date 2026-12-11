import { writeFileSync } from 'node:fs';
import { AGENT_CARD } from '../src/a2a/agent-card';

writeFileSync(
  new URL('../docs/a2a/agent-card.json', import.meta.url),
  `${JSON.stringify(AGENT_CARD, null, 2)}\n`,
);
console.log('Agent card written: docs/a2a/agent-card.json');
