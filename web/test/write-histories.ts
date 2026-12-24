import { writeFileSync } from 'node:fs';
import { histories, toFile } from './histories.ts';

writeFileSync(new URL('../../fixtures/histories.json', import.meta.url), toFile(histories()));
