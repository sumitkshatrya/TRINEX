import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

// Load root .env reliably before any workspace modules initialize state
const envCandidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../.env'),
  path.resolve(process.cwd(), '../../.env')
];

for (const candidate of envCandidates) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate, override: false });
    break;
  }
}
