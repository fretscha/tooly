// The parsed YAML is checked by shape, so it stays loosely typed.
/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-argument */
import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { runToCompose } from './compose.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const yamlOf = (command: string): any => parse(runToCompose(command).compose);
const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
const code = (value: string) => expect.objectContaining({ code: value, field: 'command' }) as unknown;

describe('runToCompose', () => {
  const full = `docker run -d --name web -p 8080:80 -v data:/usr/share/nginx/html:ro -e TZ=UTC --restart unless-stopped nginx:1.27 nginx -g 'daemon off;'`;

  test('a full command', () => {
    expect(yamlOf(full)).toEqual({
      services: {
        web: {
          image: 'nginx:1.27',
          container_name: 'web',
          ports: ['8080:80'],
          volumes: ['data:/usr/share/nginx/html:ro'],
          environment: ['TZ=UTC'],
          restart: 'unless-stopped',
          command: ['nginx', '-g', 'daemon off;'],
        },
      },
      volumes: { data: {} },
    });
    expect(runToCompose(full).compose).toContain('"8080:80"');
    expect(runToCompose(full).compose).not.toMatch(/^version:/m);
    expect(runToCompose(full).ignored).toEqual([]);
  });

  test('keys follow the table order', () => {
    const service = Object.keys(yamlOf(full).services.web);
    expect(service).toEqual(['image', 'container_name', 'ports', 'volumes', 'environment', 'restart', 'command']);
  });

  test('line continuations and = values give the spelled-out service', () => {
    expect(yamlOf('docker run \\\n  --name=web \\\n  --publish=8080:80 \\\n  nginx:1.27').services.web).toEqual({
      image: 'nginx:1.27',
      container_name: 'web',
      ports: ['8080:80'],
    });
  });

  test('sudo, container run, combined flags, quoted value and host network', () => {
    expect(yamlOf('sudo docker container run -it --rm --network=host -e "A=b c" --privileged ubuntu')).toEqual({
      services: {
        ubuntu: {
          image: 'ubuntu',
          environment: ['A=b c'],
          network_mode: 'host',
          stdin_open: true,
          tty: true,
          privileged: true,
        },
      },
    });
  });

  test('docker create is accepted', () => {
    expect(yamlOf('docker create nginx').services.nginx).toEqual({ image: 'nginx' });
  });

  test('a combined short option may end in a value option', () => {
    expect(yamlOf('docker run -dp 80:80 nginx').services.nginx.ports).toEqual(['80:80']);
  });

  test('--rm and unknown options with = are skipped and named', () => {
    expect(runToCompose('docker run --rm --gpus=all nginx').ignored).toEqual(['--rm', '--gpus']);
    expect(runToCompose('docker run --gpus=all --gpus=1 nginx').ignored).toEqual(['--gpus']);
  });

  test('ignored names options only, never values', () => {
    expect(runToCompose('docker run --token=SECRETWORD nginx').ignored.join(' ')).not.toContain('SECRETWORD');
  });

  test('a malformed value of a typed option is skipped and named', () => {
    const result = runToCompose('docker run --cpus abc --ulimit nofile=x -m "" nginx');
    expect(result.ignored).toEqual(['--cpus', '--ulimit', '-m']);
    expect(yamlOf('docker run --cpus abc nginx').services.nginx).toEqual({ image: 'nginx' });
  });

  test('a named network is declared external, a named volume at the top level', () => {
    expect(yamlOf('docker run --network backend -v ./conf:/etc/app ghcr.io/org/my_app:1.2@sha256:abc')).toEqual({
      services: {
        my_app: { image: 'ghcr.io/org/my_app:1.2@sha256:abc', volumes: ['./conf:/etc/app'], networks: ['backend'] },
      },
      networks: { backend: { external: true } },
    });
  });

  test('network modes', () => {
    for (const mode of ['host', 'none', 'bridge', 'container:db'])
      expect(yamlOf(`docker run --net ${mode} app`).services.app).toEqual({ image: 'app', network_mode: mode });
  });

  test('absolute, relative, home and anonymous volumes are not declared', () => {
    const doc = yamlOf('docker run -v /a:/b -v ./c:/d -v ~/e:/f -v /anon -v named:/g app');
    expect(doc.volumes).toEqual({ named: {} });
  });

  test('limits, logging and ulimits', () => {
    expect(
      yamlOf(
        'docker run --cpus 1.5 -m 512m --log-driver json-file --log-opt max-size=10m --ulimit nofile=1024:2048 app',
      ).services.app,
    ).toMatchObject({
      cpus: 1.5,
      mem_limit: '512m',
      logging: { driver: 'json-file', options: { 'max-size': '10m' } },
      ulimits: { nofile: { soft: 1024, hard: 2048 } },
    });
    expect(yamlOf('docker run --ulimit nproc=65535 app').services.app.ulimits).toEqual({ nproc: 65535 });
  });

  test('the entrypoint is one word, the command the words after the image', () => {
    expect(yamlOf('docker run --entrypoint "/bin/sh -c" app -x y').services.app).toEqual({
      image: 'app',
      entrypoint: ['/bin/sh -c'],
      command: ['-x', 'y'],
    });
  });

  test('the service is named after the image without registry, tag and digest, with odd characters replaced', () => {
    expect(Object.keys(yamlOf('docker run localhost:5000/team/we$b:1 x').services)).toEqual(['we-b']);
    expect(Object.keys(yamlOf('docker run --name "my app!" x').services)).toEqual(['my-app-']);
  });

  test('a flag given =true or =false', () => {
    expect(yamlOf('docker run --privileged=false app').services.app).toEqual({ image: 'app' });
    expect(yamlOf('docker run --privileged=true app').services.app.privileged).toBe(true);
  });

  test('values that look like YAML syntax survive unchanged', () => {
    const values = [
      'X=a: b #c',
      'k=[1]',
      'yes',
      'null',
      '~',
      '0123',
      '1e3',
      '!!js/function',
      'line one\nline two',
      '- item',
      '&anchor',
      '*alias',
      '{a: b}',
      'a: b',
      ' padded ',
      '',
      '---',
      '%TAG',
      '@at',
      '`tick',
    ];
    for (const value of values.filter((text) => text !== '')) {
      const doc = yamlOf(
        `docker run -e ${quote(value)} -l ${quote(value)} --dns ${quote(value)} --add-host ${quote(value)} app ${quote(value)}`,
      );
      const service = Object.values(doc.services)[0] as Record<string, unknown>;
      expect(service['environment'], value).toEqual([value]);
      expect(service['labels'], value).toEqual([value]);
      expect(service['dns'], value).toEqual([value]);
      expect(service['extra_hosts'], value).toEqual([value]);
      expect(service['command'], value).toEqual([value]);
    }
  });

  test('an image that looks like YAML syntax survives unchanged', () => {
    for (const value of ['a: b', 'yes', 'null', '0123', '1e3', '&anchor', '*alias', '{a: b}', '!!js/function', '[1]']) {
      const service = Object.values(yamlOf(`docker run ${quote(value)}`).services)[0] as Record<string, unknown>;
      expect(service['image'], value).toBe(value);
    }
  });

  test('a container name such as "a: b" survives', () => {
    const doc = yamlOf(`docker run --name ${quote('a: b')} ${quote('a: b')}`);
    expect(doc.services['a--b']).toEqual({ image: 'a: b', container_name: 'a: b' });
  });

  test('ports are written in double quotes', () => {
    expect(runToCompose('docker run -p 22:22 -p 8080:80 app').compose).toMatch(/- "22:22"\n\s+- "8080:80"/);
  });

  test('keys that come from the input cannot pollute anything', () => {
    const before = Object.getOwnPropertyNames(Object.prototype).sort();
    for (const key of ['__proto__', 'constructor', 'toString', '{a} #b']) {
      const doc = yamlOf(
        `docker run --name ${quote(key)} --log-opt ${quote(`${key}=v`)} --ulimit ${quote(`${key}=1`)} ` +
          `-v ${quote(`${key}:/d`)} --network ${quote(key)} --sysctl ${quote(`${key}=1`)} app`,
      );
      const service = Object.values(doc.services)[0] as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      expect(Object.hasOwn(service['logging'].options, key), key).toBe(true);
      expect(service['logging'].options[key]).toBe('v');
      expect(Object.hasOwn(service['ulimits'], key), key).toBe(true);
      expect(Object.hasOwn(doc.volumes, key), key).toBe(true);
      expect(Object.hasOwn(doc.networks, key), key).toBe(true);
      expect(service['sysctls']).toEqual([`${key}=1`]);
    }
    expect(Object.getOwnPropertyNames(Object.prototype).sort()).toEqual(before);
    expect(({} as Record<string, unknown>)['v']).toBeUndefined();
    expect(({} as Record<string, unknown>)['soft']).toBeUndefined();
  });

  test('the service key __proto__ is an own key', () => {
    const doc = yamlOf('docker run --name __proto__ app');
    expect(Object.hasOwn(doc.services, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  test('any environment value comes back unchanged', () => {
    const text = fc.string({ unit: 'binary' }).filter((value) => !value.includes('\0'));
    fc.assert(
      fc.property(text, (value) => {
        expect(yamlOf(`docker run -e ${quote(`K=${value}`)} app`).services.app.environment).toEqual([`K=${value}`]);
      }),
    );
  });

  test('the errors', () => {
    const cases: Array<[string, string | undefined]> = [
      ['docker ps', 'not-docker-run'],
      ['podman run nginx', 'not-docker-run'],
      ['', 'not-docker-run'],
      ['docker container', 'not-docker-run'],
      ['docker run', 'no-image'],
      ['docker run -p 80:80', 'no-image'],
      ["docker run --name web ''", 'no-image'],
      ['docker run --frobnicate x nginx', 'unknown-option'],
      ['docker run -x nginx', 'unknown-option'],
      ['docker run nginx -p', undefined],
      ['docker run --name', 'missing-value'],
      ['docker run -p', 'missing-value'],
      ['docker run -pd 80:80 nginx', 'missing-value'],
      [`docker run 'nginx`, 'invalid-command'],
      ['docker run nginx \\', 'invalid-command'],
    ];
    for (const [command, expected] of cases) {
      if (expected) expect(() => runToCompose(command), command).toThrow(code(expected));
      else expect(yamlOf(command).services.nginx.command).toEqual(['-p']);
    }
  });

  test('error messages carry no part of the command', () => {
    for (const command of [
      'ps SECRETWORD',
      'docker run --SECRETWORD',
      'docker run --SECRETWORD x nginx',
      'docker run -e SECRETWORD',
      "docker run 'SECRETWORD",
    ])
      expect(() => runToCompose(command), command).toThrow(
        expect.objectContaining({ message: expect.not.stringContaining('SECRETWORD') as unknown }) as unknown,
      );
  });

  test('a comment at the end of a pasted command is dropped', () => {
    expect(yamlOf('docker run nginx # the web server').services.nginx).toEqual({ image: 'nginx' });
  });

  test('the costliest accepted commands stay linear', () => {
    const many = `docker run ${'-e A=1 '.repeat(1_400)}app`.slice(0, 10_000);
    expect(yamlOf(many).services.app.environment).toHaveLength(1_400);
    expect(yamlOf(`docker run -${'i'.repeat(9_000)} app`).services.app.stdin_open).toBe(true);
    expect(yamlOf(`docker run ${'x'.repeat(9_900)}`).services).toBeDefined();
  });
});
