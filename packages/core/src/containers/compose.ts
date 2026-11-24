import { Document, Scalar, visit } from 'yaml';
import { ToolError } from '../errors.ts';
import { BY_NAME, SERVICE_KEYS, listOf, plainMap, takesValue, type OptionDef, type Values } from './options.ts';
import { splitWordsDetailed, type Word } from './words.ts';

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

// Taken from the words as typed, not their Compose form, so a literal dollar becomes one `-` and not two.
function serviceName(name: string | undefined, image: string): string {
  const derived = (image.split('@')[0] as string).split('/').pop()?.split(':')[0] ?? '';
  const base = name !== undefined && name !== '' ? name : derived;
  return base.replace(/[^a-zA-Z0-9._-]/g, '-') || 'app';
}

// Version 1.1 makes the writer quote nearly every string that a YAML 1.1 reader would take for something else (yes, no,
// on, off, y, n, 1:30, 2001-01-01, 1_000, 0b11), which Compose files meet in PyYAML-based tools. Numbers and booleans
// written on purpose stay as they are, and no %YAML line is written. The library leaves `=` (the value tag) and `<<`
// (the merge key) plain, so those are quoted by hand, as keys as well as values.
const QUOTED_ALWAYS = new Set(['=', '<<']);

function write(document: unknown): string {
  // The 1.1 merge tag would write a string `<<` plain whatever its style, so it is left out of the writer's tags.
  const tree = new Document(document, {
    version: '1.1',
    aliasDuplicateObjects: false,
    customTags: (tags) => tags.filter((tag) => typeof tag === 'string' || tag.tag !== 'tag:yaml.org,2002:merge'),
  });
  visit(tree, {
    Scalar(_key, node) {
      if (typeof node.value === 'string' && QUOTED_ALWAYS.has(node.value)) node.type = Scalar.QUOTE_DOUBLE;
    },
  });
  return tree.toString({ indent: 2, lineWidth: 0 });
}

const VOLUME_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;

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
  const words = splitWordsDetailed(command);
  // What follows an operator is another command, which a Compose service cannot hold; writing it into `command:`
  // would be wrong output that looks right.
  if (words.some((word) => word.operator)) {
    fail(
      'shell-operator',
      'The command joins several commands with &&, ||, | or ;. Paste the docker run command alone, or quote the ' +
        'character where it belongs to a value.',
    );
  }
  const is = (word: Word | undefined, text: string): boolean => word?.text === text;
  let at = 0;
  if (is(words[at], 'sudo')) at += 1;
  if (!is(words[at], 'docker')) notDockerRun();
  at += 1;
  if (is(words[at], 'container')) at += 1;
  if (!is(words[at], 'run') && !is(words[at], 'create')) notDockerRun();
  at += 1;

  const values: Values = new Map();
  const ignored = new Set<string>();

  // Options are recognised on the typed text, and every value that is written is the Compose form of its word.
  let nameText: string | undefined;
  const apply = (option: OptionDef, name: string, text: string, typed: string, live: readonly number[]): void => {
    if (option.kind === 'value' && option.key === 'container_name' && text !== '') nameText = typed;
    if (text === '') {
      ignored.add(name);
    } else if (option.kind === 'value') {
      values.set(option.key, text);
    } else if (option.kind === 'list') {
      listOf(values, option.key).push(text);
    } else if (option.kind === 'custom' && !option.apply(values, text, live)) {
      ignored.add(name);
    }
  };
  const next = (): Word => {
    const word = words[at];
    if (word === undefined) missingValue();
    at += 1;
    return word as Word;
  };

  let image: string | undefined;
  let imageText = '';
  while (at < words.length) {
    const current = words[at] as Word;
    const word = current.text;
    at += 1;
    if (!word.startsWith('-') || word === '-') {
      image = current.compose;
      imageText = word;
      break;
    }
    if (word.startsWith('--')) {
      // The first `=` is the same character in both forms, and the part before it holds no dollar that matters.
      const equals = word.indexOf('=');
      const name = equals < 0 ? word : word.slice(0, equals);
      const option = BY_NAME.get(name);
      if (!option) {
        if (equals < 0) unknownOption();
        ignored.add(name);
      } else if (takesValue(option)) {
        if (equals < 0) {
          const value = next();
          apply(option, name, value.compose, value.text, value.live);
        } else {
          const cut = current.compose.indexOf('=') + 1;
          const live = current.live.filter((start) => start >= cut).map((start) => start - cut);
          apply(option, name, current.compose.slice(cut), word.slice(equals + 1), live);
        }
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
        const value = next();
        apply(option, name, value.compose, value.text, value.live);
      } else if (option.kind === 'flag') values.set(option.key, true);
    });
  }
  if (image === undefined || image === '') fail('no-image', 'The command has no image.');

  const service = plainMap();
  service['image'] = image;
  for (const key of SERVICE_KEYS) if (values.has(key)) service[key] = finalise(key, values.get(key));
  const rest = words.slice(at).map((word) => word.compose);
  if (rest.length > 0) service['command'] = rest;

  const document = plainMap();
  const services = plainMap();
  services[serviceName(nameText, imageText)] = service;
  document['services'] = services;

  const volumes = plainMap();
  for (const spec of (values.get('volumes') as string[] | undefined) ?? []) {
    const colon = spec.indexOf(':');
    const source = colon < 0 ? '' : spec.slice(0, colon);
    // Only a name Docker accepts for a volume is declared: anything else (a path, `$PWD/x`, `${HOME}/x`) is a bind
    // mount for Compose, and a declared key such as `$PWD/x` makes Compose refuse the whole file. A Windows drive
    // (C:\x) is a path, whatever the one letter before its colon suggests.
    if (VOLUME_NAME.test(source) && !/^[A-Za-z]:[\\/]/.test(spec)) volumes[source] = {};
  }
  if (Object.keys(volumes).length > 0) document['volumes'] = volumes;

  const networks = plainMap();
  for (const name of (values.get('networks') as string[] | undefined) ?? []) networks[name] = { external: true };
  if (Object.keys(networks).length > 0) document['networks'] = networks;

  return { compose: write(document), ignored: [...ignored] };
}
