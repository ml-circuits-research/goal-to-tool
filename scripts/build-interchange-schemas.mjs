import { writeFile } from 'node:fs/promises';
import { interchangeSchemaText } from '../lib/sop-interchange.mjs';

for (const profile of ['catalog', 'knowledge'])
    await writeFile(new URL('../schemas/interchange-' + profile + '.sop', import.meta.url), interchangeSchemaText(profile));
