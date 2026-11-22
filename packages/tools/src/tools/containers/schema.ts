import * as v from 'valibot';
import { defineModeSpec, defineToolSpec } from '../../contract.ts';

// No urlFields and no persistFields: a docker command can hold passwords in -e options and registry names.
export const runToComposeModeSpec = defineModeSpec({
  id: 'run-to-compose',
  title: 'Docker run to Compose',
  input: v.object({ command: v.pipe(v.string(), v.minLength(1), v.maxLength(10_000)) }),
  output: v.object({ compose: v.string(), ignored: v.array(v.string()) }),
  runsOn: 'browser',
  ui: { fields: { command: { widget: 'textarea' } } },
  example: {
    command: 'docker run -d --name web -p 8080:80 -v data:/usr/share/nginx/html:ro -e TZ=UTC nginx:1.27',
  },
});

export const containersSpec = defineToolSpec({
  slug: 'containers',
  name: 'Docker run to Compose',
  description:
    'Turn a docker run (or docker create) command into a Compose file. Long and combined short options, quoted values and line continuations are read like a shell would, without expanding anything. Options the converter cannot map are skipped and listed.',
  category: 'devops',
  keywords: ['docker', 'compose', 'docker-compose', 'run', 'container', 'yaml', 'converter', 'podman'],
  aliases: [{ slug: 'docker-run-to-docker-compose-converter', mode: 'run-to-compose' }],
  modes: [runToComposeModeSpec],
});
