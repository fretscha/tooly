/** The service being built: compose key to value, in the order the options were met. */
export type Values = Map<string, unknown>;

export type OptionDef =
  | { names: readonly string[]; kind: 'flag'; key: string }
  /** `-d`: Compose services run detached anyway, so it is dropped without a trace. */
  | { names: readonly string[]; kind: 'drop' }
  /** `--rm`: no Compose equivalent for a service; skipped and named in `ignored`. */
  | { names: readonly string[]; kind: 'skip' }
  | { names: readonly string[]; kind: 'value'; key: string }
  | { names: readonly string[]; kind: 'list'; key: string }
  /**
   * `apply` returns false for a value it cannot use, and the option is then skipped and named. `live` lists where in
   * the value the shell would have run a command (see `Word`).
   */
  | {
      names: readonly string[];
      kind: 'custom';
      keys: readonly string[];
      apply: (values: Values, text: string, live: readonly number[]) => boolean;
    };

// Maps from the input are built without a prototype, so a key such as `__proto__` is just a key.
export const plainMap = (): Record<string, unknown> => Object.create(null) as Record<string, unknown>;

export function listOf(values: Values, key: string): string[] {
  let list = values.get(key) as string[] | undefined;
  if (!list) {
    list = [];
    values.set(key, list);
  }
  return list;
}

function mapOf(values: Values, key: string): Record<string, unknown> {
  let map = values.get(key) as Record<string, unknown> | undefined;
  if (!map) {
    map = plainMap();
    values.set(key, map);
  }
  return map;
}

function childOf(parent: Record<string, unknown>, key: string): Record<string, unknown> {
  let map = parent[key] as Record<string, unknown> | undefined;
  if (!map) {
    map = plainMap();
    parent[key] = map;
  }
  return map;
}

const NETWORK_MODES = new Set(['host', 'none', 'bridge']);
const network = (values: Values, text: string): boolean => {
  // Docker keeps the last --network, and Compose refuses network_mode together with networks, so each kind clears
  // the other; several named networks in a row still accumulate.
  if (NETWORK_MODES.has(text) || text.startsWith('container:')) {
    values.delete('networks');
    values.set('network_mode', text);
  } else {
    values.delete('network_mode');
    listOf(values, 'networks').push(text);
  }
  return true;
};

const ULIMIT = /^([^=]+)=(-?\d+)(?::(-?\d+))?$/;
const ulimit = (values: Values, text: string): boolean => {
  const found = ULIMIT.exec(text);
  if (!found) return false;
  const soft = Number(found[2]);
  const hard = found[3] === undefined ? undefined : Number(found[3]);
  if (!Number.isSafeInteger(soft) || (hard !== undefined && !Number.isSafeInteger(hard))) return false;
  mapOf(values, 'ulimits')[found[1] as string] = hard === undefined ? soft : { soft, hard };
  return true;
};

// Digits with an optional single dot and at least one digit: 1.5, .5 and 1. are all valid for Docker.
const CPUS = /^(?:\d{1,15}\.?\d{0,15}|\.\d{1,15})$/;
const cpus = (values: Values, text: string): boolean => {
  if (!CPUS.test(text)) return false;
  values.set('cpus', Number(text));
  return true;
};

const logDriver = (values: Values, text: string): boolean => {
  mapOf(values, 'logging')['driver'] = text;
  return true;
};

const logOption = (values: Values, text: string): boolean => {
  const at = text.indexOf('=');
  const name = at < 0 ? text : text.slice(0, at);
  if (name === '') return false;
  const options = childOf(mapOf(values, 'logging'), 'options');
  options[name] = at < 0 ? '' : text.slice(at + 1);
  return true;
};

// Docker runs the entrypoint as one program; a one-word list says the same in Compose, a string would be split.
const entrypoint = (values: Values, text: string): boolean => {
  values.set('entrypoint', [text]);
  return true;
};

// Compose runs no commands. `$(pwd)` and `` `pwd` `` are the working directory, which Compose interpolates from its
// own environment as `${PWD}`; any other substitution cannot be written, so the volume is skipped and named. Only a
// substitution the shell would run (`live`, offsets into `text`) counts: a literal one in the same word stays as
// typed. In the Compose form a `$(` that the shell kept literal is already `$$(`, so a pair of dollars is stepped over
// as a whole.
const PWD_IDIOM = /\$\$|\$\(pwd\)|`pwd`/g;
// `%cd%` and other cmd.exe variables are expanded by Windows' shell only; Compose has no equivalent.
const CMD_VARIABLE = /%[A-Za-z_][A-Za-z0-9_]*%/;
const volume = (values: Values, text: string, live: readonly number[]): boolean => {
  const isLive = new Set(live);
  const pwd = new Set<number>();
  const spec = text.replace(PWD_IDIOM, (found, offset: number) => {
    if (found === '$$' || !isLive.has(offset)) return found;
    // The whole match is covered, so the closing backtick of `pwd` is not read as the start of another command.
    for (let at = offset; at < offset + found.length; at += 1) pwd.add(at);
    return '${PWD}';
  });
  // Decided from the offsets the splitter recorded, not from the text: a dollar kept literal next to a live one
  // (a quoted lone dollar before an unquoted substitution) would otherwise pair up with it in a text search.
  const runs = live.some((offset) => !pwd.has(offset));
  if (runs || CMD_VARIABLE.test(spec)) return false;
  listOf(values, 'volumes').push(spec);
  return true;
};

/** The option table, in the order the keys appear in the service. Adding an option is one line. */
export const OPTIONS: readonly OptionDef[] = [
  { names: ['--name'], kind: 'value', key: 'container_name' },
  { names: ['-h', '--hostname'], kind: 'value', key: 'hostname' },
  { names: ['-u', '--user'], kind: 'value', key: 'user' },
  { names: ['-w', '--workdir'], kind: 'value', key: 'working_dir' },
  { names: ['--entrypoint'], kind: 'custom', keys: ['entrypoint'], apply: entrypoint },
  { names: ['-p', '--publish'], kind: 'list', key: 'ports' },
  { names: ['--expose'], kind: 'list', key: 'expose' },
  { names: ['-v', '--volume'], kind: 'custom', keys: ['volumes'], apply: volume },
  { names: ['--tmpfs'], kind: 'list', key: 'tmpfs' },
  { names: ['-e', '--env'], kind: 'list', key: 'environment' },
  { names: ['--env-file'], kind: 'list', key: 'env_file' },
  { names: ['-l', '--label'], kind: 'list', key: 'labels' },
  { names: ['--network', '--net'], kind: 'custom', keys: ['network_mode', 'networks'], apply: network },
  { names: ['--add-host'], kind: 'list', key: 'extra_hosts' },
  { names: ['--dns'], kind: 'list', key: 'dns' },
  { names: ['--link'], kind: 'list', key: 'links' },
  { names: ['--restart'], kind: 'value', key: 'restart' },
  { names: ['-i', '--interactive'], kind: 'flag', key: 'stdin_open' },
  { names: ['-t', '--tty'], kind: 'flag', key: 'tty' },
  { names: ['--privileged'], kind: 'flag', key: 'privileged' },
  { names: ['--read-only'], kind: 'flag', key: 'read_only' },
  { names: ['--init'], kind: 'flag', key: 'init' },
  { names: ['--cap-add'], kind: 'list', key: 'cap_add' },
  { names: ['--cap-drop'], kind: 'list', key: 'cap_drop' },
  { names: ['--device'], kind: 'list', key: 'devices' },
  { names: ['--security-opt'], kind: 'list', key: 'security_opt' },
  { names: ['--sysctl'], kind: 'list', key: 'sysctls' },
  { names: ['--ulimit'], kind: 'custom', keys: ['ulimits'], apply: ulimit },
  { names: ['-m', '--memory'], kind: 'value', key: 'mem_limit' },
  { names: ['--cpus'], kind: 'custom', keys: ['cpus'], apply: cpus },
  { names: ['--shm-size'], kind: 'value', key: 'shm_size' },
  { names: ['--pid'], kind: 'value', key: 'pid' },
  { names: ['--ipc'], kind: 'value', key: 'ipc' },
  { names: ['--platform'], kind: 'value', key: 'platform' },
  { names: ['--pull'], kind: 'value', key: 'pull_policy' },
  { names: ['--log-driver'], kind: 'custom', keys: ['logging'], apply: logDriver },
  { names: ['--log-opt'], kind: 'custom', keys: ['logging'], apply: logOption },
  { names: ['-d', '--detach'], kind: 'drop' },
  { names: ['--rm'], kind: 'skip' },
];

export const BY_NAME: ReadonlyMap<string, OptionDef> = new Map(
  OPTIONS.flatMap((option) => option.names.map((name) => [name, option] as const)),
);

/** Compose keys of the service in output order, `image` before and `command` after them. */
export const SERVICE_KEYS: readonly string[] = [
  ...new Set(
    OPTIONS.flatMap((option) => {
      if ('keys' in option) return option.keys;
      return 'key' in option ? [option.key] : [];
    }),
  ),
];

export const takesValue = (option: OptionDef): boolean =>
  option.kind === 'value' || option.kind === 'list' || option.kind === 'custom';
