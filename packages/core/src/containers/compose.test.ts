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
      // Only a legal volume name becomes a top-level key; the others stay in the service's list only.
      if (/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(key)) expect(Object.hasOwn(doc.volumes, key), key).toBe(true);
      else expect(doc.volumes, key).toBeUndefined();
      expect(service['volumes']).toEqual([`${key}:/d`]);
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
      'docker run nginx && SECRETWORD',
    ])
      expect(() => runToCompose(command), command).toThrow(
        expect.objectContaining({ message: expect.not.stringContaining('SECRETWORD') as unknown }) as unknown,
      );
  });

  test('an unquoted &&, ||, | or ; is refused, since the rest is another command; a quoted one is a word', () => {
    for (const command of [
      'docker run -d --name web nginx && docker logs -f web',
      'docker run nginx || true',
      'docker run nginx | tee log',
      'docker run nginx ; echo done',
      'docker run nginx; echo done',
      'docker run -e A=b;c nginx',
      'docker run nginx&&x',
    ])
      expect(() => runToCompose(command), command).toThrow(code('shell-operator'));
    expect(yamlOf(`docker run nginx '&&' "||" \\| ';' a\\;b`).services.nginx.command).toEqual([
      '&&',
      '||',
      '|',
      ';',
      'a;b',
    ]);
    expect(yamlOf('docker run nginx # then && docker logs').services.nginx).toEqual({ image: 'nginx' });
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

describe('dollar signs', () => {
  const env = (command: string): unknown => yamlOf(command).services.app.environment;

  test('a dollar the shell keeps literal is doubled, one it would expand stays as typed', () => {
    expect(env(`docker run -e 'PW=pa$word' app`)).toEqual(['PW=pa$$word']);
    expect(env(`docker run -e "PW=pa\\$word" app`)).toEqual(['PW=pa$$word']);
    expect(env(`docker run -e PW=pa\\$word app`)).toEqual(['PW=pa$$word']);
    expect(env(`docker run -e "H=$HOME" app`)).toEqual(['H=$HOME']);
    expect(env(`docker run -e H=$HOME app`)).toEqual(['H=$HOME']);
    expect(env(`docker run -e 'A=$$' app`)).toEqual(['A=$$$$']);
    expect(env(`docker run --env='A=$x' app`)).toEqual(['A=$$x']);
  });

  test('the same holds for labels, command words, entrypoint, hostname, volume source and image', () => {
    const doc = yamlOf(`docker run -l 'k=$v' --entrypoint '$e' --hostname='h$' -v '$vol:/d' '$img' '$c' "$d" \\$e`);
    const service = doc.services['-img'];
    expect(service.labels).toEqual(['k=$$v']);
    expect(service.entrypoint).toEqual(['$$e']);
    expect(service.hostname).toBe('h$$');
    expect(service.volumes).toEqual(['$$vol:/d']);
    expect(service.image).toBe('$$img');
    expect(service.command).toEqual(['$$c', '$d', '$$e']);
    // A literal `$vol` is no legal volume name (Docker refuses it too), so it is not declared.
    expect(doc.volumes).toBeUndefined();
  });

  test('the service name is made from the typed text, a literal dollar becoming one dash', () => {
    expect(Object.keys(yamlOf('docker run --name=a\\$b app').services)).toEqual(['a-b']);
    expect(yamlOf('docker run --name=a\\$b app').services['a-b'].container_name).toBe('a$$b');
  });

  test('$ followed by a single quote (ANSI-C quoting) is refused, without echoing the command', () => {
    expect(() => runToCompose(`docker run -e $'A=SECRETWORD' app`)).toThrow(
      expect.objectContaining({
        code: 'invalid-command',
        field: 'command',
        message: expect.not.stringContaining('SECRETWORD') as unknown,
      }) as unknown,
    );
    // A lone dollar in double quotes is text for the shell, so Compose gets it doubled.
    expect(env(`docker run -e "A=$'x'" app`)).toEqual([`A=$$'x'`]);
  });

  test('a value in single quotes comes back from the YAML once the doubled dollars are undone', () => {
    const text = fc.string({ unit: 'binary' }).filter((value) => !value.includes('\0'));
    fc.assert(
      fc.property(text, (value) => {
        const [entry] = env(`docker run -e ${quote(`K=${value}`)} app`) as string[];
        expect((entry ?? '').replaceAll('$$', '$')).toBe(`K=${value}`);
      }),
    );
  });
});

describe('networks', () => {
  test('the last network option wins between a mode and named networks', () => {
    expect(yamlOf('docker run --network x --net host app')).toEqual({
      services: { app: { image: 'app', network_mode: 'host' } },
    });
    expect(yamlOf('docker run --net host --network x --network y app')).toEqual({
      services: { app: { image: 'app', networks: ['x', 'y'] } },
      networks: { x: { external: true }, y: { external: true } },
    });
    expect(yamlOf('docker run --network a --network b app').services.app.networks).toEqual(['a', 'b']);
  });
});

describe('volumes that are paths', () => {
  test('a Windows drive path and a UNC path are not named volumes', () => {
    const doc = yamlOf(`docker run -v 'C:\\x:/y' -v 'd:/z:/w' -v '\\\\server\\share:/y' -v named:/n app`);
    expect(doc.volumes).toEqual({ named: {} });
    expect(doc.services.app.volumes).toEqual(['C:\\x:/y', 'd:/z:/w', '\\\\server\\share:/y', 'named:/n']);
  });
});

describe('volume sources that are not volume names', () => {
  test('a variable-based path is a bind mount left to Compose interpolation, not a named volume', () => {
    const pwd = yamlOf('docker run -v $PWD/html:/usr/share/nginx/html -p 8080:80 nginx');
    expect(pwd).toEqual({
      services: { nginx: { image: 'nginx', ports: ['8080:80'], volumes: ['$PWD/html:/usr/share/nginx/html'] } },
    });
    const home = yamlOf('docker run -v ${HOME}/.aws:/root/.aws:ro amazon/aws-cli');
    expect(home).toEqual({
      services: { 'aws-cli': { image: 'amazon/aws-cli', volumes: ['${HOME}/.aws:/root/.aws:ro'] } },
    });
  });

  test('$(pwd) and `pwd` become ${PWD}, which Compose reads from the environment it runs in', () => {
    const dollar = runToCompose('docker run -v "$(pwd)":/app -w /app node');
    expect(parse(dollar.compose)).toEqual({
      services: { node: { image: 'node', working_dir: '/app', volumes: ['${PWD}:/app'] } },
    });
    expect(dollar.ignored).toEqual([]);
    const tick = runToCompose('docker run -v `pwd`:/data alpine');
    expect(parse(tick.compose)).toEqual({ services: { alpine: { image: 'alpine', volumes: ['${PWD}:/data'] } } });
    expect(tick.ignored).toEqual([]);
    expect(yamlOf('docker run -v "$(pwd)/conf:/etc/app" app').services.app.volumes).toEqual(['${PWD}/conf:/etc/app']);
  });

  test('%cd% and any other command substitution cannot be written for Compose: the volume is skipped and named', () => {
    for (const command of [
      'docker run -v %cd%:/data alpine',
      'docker run -v "$(git rev-parse --show-toplevel)":/src alpine',
      'docker run -v "$(pwd)":"`echo /x`" alpine',
      'docker run -v /home/`whoami`:/h alpine',
      'docker run --volume="$(dirname $0)":/d alpine',
    ]) {
      const result = runToCompose(command);
      expect(result.ignored, command).toEqual([command.includes('--volume') ? '--volume' : '-v']);
      expect(parse(result.compose), command).toEqual({ services: { alpine: { image: 'alpine' } } });
    }
  });

  test('a substitution the shell keeps literal is not run and not rewritten', () => {
    const result = runToCompose("docker run -v '$(pwd)':/a -v '`pwd`:/b' -v \\`pwd\\`:/c app");
    expect(result.ignored).toEqual([]);
    expect(parse(result.compose).services.app.volumes).toEqual(['$$(pwd):/a', '`pwd`:/b', '`pwd`:/c']);
  });

  test('an unquoted substitution that holds whitespace is one shell word the tool cannot express: invalid-command', () => {
    for (const command of [
      'docker run -v $( pwd ):/x app',
      'docker run -v $(dirname $0):/x app',
      'docker run -v `dirname $0`:/x app',
      'docker run -v $(unclosed /x app',
      'docker run -v \\$( pwd ):/x app',
      'docker run -v $(a $(b c)):/x app',
      'docker run -v $((1 + 2)):/x app',
      'docker run -e X=${VAR:-a b} app',
      'docker run -e X=${VAR:-a app',
      'docker run -v $(x',
      'docker run -v `x',
      'docker run -v (a):/x app',
    ])
      expect(() => runToCompose(command), command).toThrow(code('invalid-command'));
    // Without whitespace the word stays one word; `;` inside it is still an operator, so it is a refusal as before.
    expect(() => runToCompose('docker run -v $(a;b):/x app')).toThrow(code('shell-operator'));
    expect(runToCompose('docker run -v $(pwd):/x app').ignored).toEqual([]);
  });

  test('a dollar the shell keeps literal next to a live substitution does not hide it', () => {
    const id = runToCompose('docker run -v "$"$(id):/a app');
    expect(id.ignored).toEqual(['-v']);
    expect(parse(id.compose).services.app.volumes).toBeUndefined();
    const pwd = runToCompose('docker run -v "$"$(pwd):/a app');
    expect(pwd.ignored).toEqual([]);
    expect(parse(pwd.compose).services.app.volumes).toEqual(['$$${PWD}:/a']);
  });

  test('quoted text with spaces and unquoted forms without spaces are left alone', () => {
    expect(runToCompose("docker run -v '$( pwd )':/a app").ignored).toEqual([]);
    expect(runToCompose('docker run -v "$( pwd )":/a app').ignored).toEqual(['-v']);
    expect(runToCompose('docker run -e "X=${VAR:-a b}" app').ignored).toEqual([]);
    expect(runToCompose('docker run -v $((1+2)):/x app').ignored).toEqual(['-v']);
    expect(runToCompose('docker run -e X=${VAR:-a} app').ignored).toEqual([]);
  });

  test('a literal `pwd` next to a live substitution in the same word is not rewritten', () => {
    const mixed = runToCompose(`docker run -v '\`pwd\`'"$(pwd)":/a -v "$(pwd)"'\`pwd\`':/b -v '$(pwd)'"$(pwd)":/c app`);
    expect(mixed.ignored).toEqual([]);
    expect(parse(mixed.compose).services.app.volumes).toEqual(['`pwd`${PWD}:/a', '${PWD}`pwd`:/b', '$$(pwd)${PWD}:/c']);
    const other = runToCompose(`docker run -v '\`pwd\`'"$(id)":/a app`);
    expect(other.ignored).toEqual(['-v']);
    const equals = runToCompose(`docker run --volume='\`pwd\`'"$(pwd)":/a app`);
    expect(parse(equals.compose).services.app.volumes).toEqual(['`pwd`${PWD}:/a']);
  });

  test('only a source that is a legal volume name is declared at the top level', () => {
    const doc = yamlOf(`docker run -v data:/a -v my.vol_1-x:/b -v 9x:/c -v _x:/d -v 'a b:/e' -v x@y:/f app`);
    expect(doc.volumes).toEqual({ data: {}, 'my.vol_1-x': {}, '9x': {} });
  });
});

describe('cpus', () => {
  test('.5 and 1. are numbers, a second dot or a bare dot is skipped', () => {
    expect(yamlOf('docker run --cpus .5 app').services.app.cpus).toBe(0.5);
    expect(yamlOf('docker run --cpus 1. app').services.app.cpus).toBe(1);
    expect(runToCompose('docker run --cpus 1.2.3 --cpus . app').ignored).toEqual(['--cpus']);
  });
});

describe('YAML 1.1 readers', () => {
  const hostile = [
    'yes',
    'no',
    'on',
    'off',
    'y',
    'n',
    'Yes',
    '1:30',
    '12:30:45',
    '2001-01-01',
    '1_000',
    '0b11',
    '=',
    '<<',
  ];
  const reading = [{}, { version: '1.1' as const }];

  test('strings a 1.1 reader would misread are quoted wherever input becomes a scalar', () => {
    for (const value of hostile) {
      const command = `docker run -e ${quote(value)} -l ${quote(value)} --dns ${quote(value)} --restart ${quote(value)} --hostname ${quote(value)} -u ${quote(value)} --name ${quote(value)} ${quote(value)} ${quote(value)}`;
      const { compose } = runToCompose(command);
      for (const options of reading) {
        const doc = parse(compose, options);
        const key = value.replace(/[^a-zA-Z0-9._-]/g, '-');
        const service = doc.services[key];
        expect(service, value).toBeDefined();
        expect(service.image, value).toBe(value);
        expect(service.container_name, value).toBe(value);
        expect(service.restart, value).toBe(value);
        expect(service.hostname, value).toBe(value);
        expect(service.user, value).toBe(value);
        for (const key of ['environment', 'labels', 'dns', 'command'])
          expect(service[key], `${key} ${value}`).toEqual([value]);
      }
      expect(compose, value).toMatch(/^ {4}restart: ["']/m);
      expect(compose, value).toMatch(/^ {4}container_name: ["']/m);
      expect(compose, value).toMatch(/^ {4}image: ["']/m);
      expect(compose, value).toMatch(/^ {6}- ["']/m);
      // The service key is the value with odd characters turned into dashes; where that changed nothing, it is quoted.
      if (value.replace(/[^a-zA-Z0-9._-]/g, '-') === value) expect(compose, value).toMatch(/^ {2}["']/m);
    }
    expect(runToCompose('docker run --restart no app').compose).toMatch(/restart: ["']no["']/);
  });

  test('numbers, booleans and ports written on purpose stay what they are', () => {
    const { compose } = runToCompose(
      'docker run -it --cpus 1.5 --ulimit nofile=1024:2048 --ulimit nproc=5 -p 8080:80 -p 22:22 app',
    );
    expect(compose).toMatch(/^ {4}tty: true$/m);
    expect(compose).toMatch(/^ {4}cpus: 1\.5$/m);
    expect(compose).toMatch(/^ {6}nproc: 5$/m);
    expect(compose).toContain('- "8080:80"');
    expect(compose).toContain('- "22:22"');
    expect(compose).not.toMatch(/%YAML/);
    for (const options of reading) {
      const service = parse(compose, options).services.app;
      expect(service).toMatchObject({
        tty: true,
        stdin_open: true,
        cpus: 1.5,
        ports: ['8080:80', '22:22'],
        ulimits: { nofile: { soft: 1024, hard: 2048 }, nproc: 5 },
      });
    }
  });
});

describe('merge key and value tag as keys', () => {
  test('<< as a key of a map from the input is quoted and stays a plain key', () => {
    const { compose } = runToCompose(`docker run --log-opt '<<=x' --ulimit '<<=1' -v '<<:/d' --network '<<' app`);
    expect(compose).toContain('"<<": x');
    for (const options of [{}, { version: '1.1' as const }]) {
      const doc = parse(compose, options);
      expect(Object.keys(doc.services.app.logging.options)).toEqual(['<<']);
      expect(Object.keys(doc.services.app.ulimits)).toEqual(['<<']);
      expect(doc.services.app.volumes).toEqual(['<<:/d']);
      expect(Object.keys(doc.networks)).toEqual(['<<']);
    }
  });
});
