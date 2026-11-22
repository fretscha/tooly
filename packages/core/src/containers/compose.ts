import { Scalar } from 'yaml';
import { ToolError } from '../errors.ts';
import { stringifyYaml } from '../format/yaml.ts';
import { BY_NAME, SERVICE_KEYS, listOf, plainMap, takesValue, type OptionDef, type Values } from './options.ts';
import { splitWords } from './words.ts';

function fail(code: string, message: string): never {
  throw new ToolError(code, message, { field: 'command' });
}
const notDockerRun = (): never =>
  fail('not-docker-run', 'The command is not a docker run, docker container run or docker create.');
const unknownOption = (): never =>
  fail('unknown-option', 'An option is not known. Write an option that takes a value as --name=value to skip it.');
const missingValue = (): never => fail('missing-value', 'An option that takes a value has none.');

/** A port such as 8080:80 is a number in base 60 for YAML 1.1 readers, so it is always written in double quotes. */
function quoted(text: string): Scalar {
  const scalar = new Scalar(text);
  scalar.type = Scalar.QUOTE_DOUBLE;
  return scalar;
}

function serviceName(values: Values, image: string): string {
  const named = values.get('container_name');
  const derived = (image.split('@')[0] as string).split('/').pop()?.split(':')[0] ?? '';
  const base = typeof named === 'string' && named !== '' ? named : derived;
  return base.replace(/[^a-zA-Z0-9._-]/g, '-') || 'app';
}

function finalise(key: string, value: unknown): unknown {
  if (key === 'ports') return (value as string[]).map(quoted);
  if (key === 'logging') {
    const { driver, options } = value as { driver?: unknown; options?: unknown };
    const logging = plainMap();
    if (driver !== undefined) logging['driver'] = driver;
    if (options !== undefined) logging['options'] = options;
    return logging;
  }
  return value;
}

export function runToCompose(command: string): { compose: string; ignored: string[] } {
  const words = splitWords(command);
  let at = 0;
  if (words[at] === 'sudo') at += 1;
  if (words[at] !== 'docker') notDockerRun();
  at += 1;
  if (words[at] === 'container') at += 1;
  if (words[at] !== 'run' && words[at] !== 'create') notDockerRun();
  at += 1;

  const values: Values = new Map();
  const ignored = new Set<string>();

  const apply = (option: OptionDef, name: string, text: string): void => {
    if (text === '') {
      ignored.add(name);
    } else if (option.kind === 'value') {
      values.set(option.key, text);
    } else if (option.kind === 'list') {
      listOf(values, option.key).push(text);
    } else if (option.kind === 'custom' && !option.apply(values, text)) {
      ignored.add(name);
    }
  };
  const next = (): string => {
    const word = words[at];
    if (word === undefined) missingValue();
    at += 1;
    return word as string;
  };

  let image: string | undefined;
  while (at < words.length) {
    const word = words[at] as string;
    at += 1;
    if (!word.startsWith('-') || word === '-') {
      image = word;
      break;
    }
    if (word.startsWith('--')) {
      const equals = word.indexOf('=');
      const name = equals < 0 ? word : word.slice(0, equals);
      const option = BY_NAME.get(name);
      if (!option) {
        if (equals < 0) unknownOption();
        ignored.add(name);
      } else if (takesValue(option)) {
        apply(option, name, equals < 0 ? next() : word.slice(equals + 1));
      } else if (option.kind === 'flag') {
        const given = equals < 0 ? 'true' : word.slice(equals + 1);
        if (given === 'true') values.set(option.key, true);
        else if (given !== 'false') ignored.add(name);
      } else if (option.kind === 'skip' || equals >= 0) {
        ignored.add(name);
      }
      continue;
    }
    const letters = Array.from(word.slice(1));
    letters.forEach((letter, index) => {
      const name = `-${letter}`;
      const option = BY_NAME.get(name);
      if (!option) unknownOption();
      else if (takesValue(option)) {
        if (index < letters.length - 1) missingValue();
        apply(option, name, next());
      } else if (option.kind === 'flag') values.set(option.key, true);
    });
  }
  if (image === undefined || image === '') fail('no-image', 'The command has no image.');

  const service = plainMap();
  service['image'] = image;
  for (const key of SERVICE_KEYS) if (values.has(key)) service[key] = finalise(key, values.get(key));
  const rest = words.slice(at);
  if (rest.length > 0) service['command'] = rest;

  const document = plainMap();
  const services = plainMap();
  services[serviceName(values, image)] = service;
  document['services'] = services;

  const volumes = plainMap();
  for (const spec of (values.get('volumes') as string[] | undefined) ?? []) {
    const colon = spec.indexOf(':');
    const source = colon < 0 ? '' : spec.slice(0, colon);
    if (source !== '' && !/^[/.~]/.test(source)) volumes[source] = {};
  }
  if (Object.keys(volumes).length > 0) document['volumes'] = volumes;

  const networks = plainMap();
  for (const name of (values.get('networks') as string[] | undefined) ?? []) networks[name] = { external: true };
  if (Object.keys(networks).length > 0) document['networks'] = networks;

  return { compose: stringifyYaml(document, 2), ignored: [...ignored] };
}
