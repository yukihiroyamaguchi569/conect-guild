import { isAbsolute, join } from 'node:path';

/**
 * Issue #344: `npm run autostart -- install | uninstall | status`. Runs `npm run dev:all`
 * (collector and the Vite dev server) as a macOS LaunchAgent: it starts at login and comes back
 * when it stops. The plist is built here from fixed values and paths found at install time; the
 * label and the working directory cannot be changed by arguments or environment variables.
 */

const AUTOSTART_USAGE = '使い方: npm run autostart -- install | uninstall | status\n';

export const AUTOSTART_LABEL = 'llc.conect.guild.dev-all';

/** Seconds launchd waits before starting the job again, so a failing start does not spin. */
const THROTTLE_SECONDS = 30;

/** launchd's own PATH for jobs, which has neither node nor gh. */
const LAUNCHD_DEFAULT_PATH = ['/usr/bin', '/bin', '/usr/sbin', '/sbin'];
const HOMEBREW_BIN = '/opt/homebrew/bin';

export type AutostartCommand = 'install' | 'uninstall' | 'status';

export function parseAutostartArgs(args: readonly string[]): AutostartCommand | null {
  if (args.length !== 1) return null;
  const [command] = args;
  return command === 'install' || command === 'uninstall' || command === 'status' ? command : null;
}

export function xmlEscape(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export interface AutostartPaths {
  readonly agentsDir: string;
  readonly plist: string;
  readonly logDir: string;
  readonly stdoutLog: string;
  readonly stderrLog: string;
}

export function autostartPaths(home: string): AutostartPaths {
  const agentsDir = join(home, 'Library', 'LaunchAgents');
  const logDir = join(home, 'Library', 'Logs', 'conect-guild');
  return {
    agentsDir,
    plist: join(agentsDir, `${AUTOSTART_LABEL}.plist`),
    logDir,
    stdoutLog: join(logDir, 'dev-all.log'),
    stderrLog: join(logDir, 'dev-all.err.log'),
  };
}

export interface NpmLocation {
  readonly npm: string;
  readonly binDir: string;
}

/**
 * The npm of the installing shell's PATH, from the first absolute folder that has both npm and
 * node (npm starts with `#!/usr/bin/env node`). The folder is taken as written, not resolved:
 * Homebrew's /opt/homebrew/bin stays valid across node upgrades, while `process.execPath`
 * points into a versioned Cellar folder that an upgrade removes. node_modules folders (the
 * `.bin` folders `npm run` puts first) are skipped.
 */
export function findNpm(
  envPath: string | undefined,
  isExecutable: (path: string) => boolean,
): NpmLocation | null {
  for (const dir of (envPath ?? '').split(':')) {
    if (!isAbsolute(dir) || dir.split('/').includes('node_modules')) continue;
    const npm = join(dir, 'npm');
    if (isExecutable(npm) && isExecutable(join(dir, 'node'))) return { npm, binDir: dir };
  }
  return null;
}

export interface PlistInput extends NpmLocation {
  readonly repoRoot: string;
  readonly paths: AutostartPaths;
}

function jobPath(binDir: string): string {
  return [...new Set([binDir, HOMEBREW_BIN, ...LAUNCHD_DEFAULT_PATH])].join(':');
}

function keyString(key: string, value: string, indent: string): string[] {
  return [`${indent}<key>${key}</key>`, `${indent}<string>${xmlEscape(value)}</string>`];
}

export function buildPlist(input: PlistInput): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    ...keyString('Label', AUTOSTART_LABEL, '  '),
    '  <key>ProgramArguments</key>',
    '  <array>',
    ...[input.npm, 'run', 'dev:all'].map((arg) => `    <string>${xmlEscape(arg)}</string>`),
    '  </array>',
    ...keyString('WorkingDirectory', input.repoRoot, '  '),
    '  <key>EnvironmentVariables</key>',
    '  <dict>',
    ...keyString('PATH', jobPath(input.binDir), '    '),
    '  </dict>',
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>KeepAlive</key>',
    '  <true/>',
    '  <key>ThrottleInterval</key>',
    `  <integer>${String(THROTTLE_SECONDS)}</integer>`,
    ...keyString('StandardOutPath', input.paths.stdoutLog, '  '),
    ...keyString('StandardErrorPath', input.paths.stderrLog, '  '),
    '</dict>',
    '</plist>',
  ];
  return `${lines.join('\n')}\n`;
}

const STATUS_KEYS = ['state', 'runs', 'pid', 'last exit code'];

/** The lines of `launchctl print` worth showing; the rest (environment, paths) is left out. */
export function summarizePrint(output: string): string[] {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => STATUS_KEYS.some((key) => line.startsWith(`${key} = `)));
}

export interface LaunchctlResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface AutostartDeps {
  readonly platform: string;
  readonly uid: number | undefined;
  readonly home: string;
  /** The repository root, from the location of the code; `npm run dev:all` runs there. */
  readonly repoRoot: string;
  readonly envPath: string | undefined;
  readonly isExecutable: (path: string) => boolean;
  /** Creates the folder and its parents; no error when it exists. */
  readonly makeDir: (dir: string) => void;
  readonly writeFile: (path: string, content: string) => void;
  /** Removes the file; false when there was none. */
  readonly removeFile: (path: string) => boolean;
  /** Replaces `to` with `from` in one step. */
  readonly renameFile: (from: string, to: string) => void;
  readonly launchctl: (args: readonly string[]) => LaunchctlResult;
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
}

interface Job {
  readonly domain: string;
  readonly service: string;
  readonly paths: AutostartPaths;
}

/**
 * The codes launchctl gives for a service that is not loaded, checked on macOS 27: `bootout`
 * gives 3 ("No such process") and `print` gives 113 ("Could not find service"). Any other
 * failure is reported, so a job that may still be loaded is never taken for gone.
 */
const BOOTOUT_NOT_LOADED = 3;
const PRINT_NOT_LOADED = 113;

function launchctlFailure(verb: string, result: LaunchctlResult): string {
  return `launchctl ${verb} が失敗しました（${String(result.code)}）: ${result.stderr.trim()}\n`;
}

/** Unloads the job. 'failed' when it may still be loaded (launchctl said something else). */
function unload(job: Job, deps: AutostartDeps): 'unloaded' | 'not-loaded' | 'failed' {
  const result = deps.launchctl(['bootout', job.service]);
  if (result.code === 0) return 'unloaded';
  if (result.code === BOOTOUT_NOT_LOADED) return 'not-loaded';
  deps.err(launchctlFailure('bootout', result));
  return 'failed';
}

/**
 * Characters a path in the plist must not have: control characters, and anything XML 1.0 does
 * not allow (U+FFFE, U+FFFF, lone surrogates). Such paths are refused rather than escaped.
 */
const UNSAFE_CHARACTER = /\p{Cc}|[^\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u;

export function hasUnsafeCharacter(values: readonly string[]): boolean {
  return values.some((value) => UNSAFE_CHARACTER.test(value));
}

function install(job: Job, deps: AutostartDeps): number {
  const npm = findNpm(deps.envPath, deps.isExecutable);
  if (npm === null) {
    deps.err('PATH に npm と node が並んだフォルダが見つかりません。何も入れませんでした\n');
    return 1;
  }
  if (hasUnsafeCharacter([npm.npm, deps.repoRoot, deps.home])) {
    deps.err('パスに制御文字など、plist に書けない文字が入っています。何も入れませんでした\n');
    return 1;
  }
  // Write the new plist beside the old one first: a failed write leaves the running job alone.
  const staged = `${job.paths.plist}.new`;
  deps.makeDir(job.paths.agentsDir);
  deps.makeDir(job.paths.logDir);
  deps.writeFile(staged, buildPlist({ ...npm, repoRoot: deps.repoRoot, paths: job.paths }));
  // A job that cannot be unloaded is left as it was, plist included.
  if (unload(job, deps) === 'failed') {
    deps.removeFile(staged);
    deps.err('前に入れたものを外せませんでした。何も書き換えていません\n');
    return 1;
  }
  deps.renameFile(staged, job.paths.plist);
  const loaded = deps.launchctl(['bootstrap', job.domain, job.paths.plist]);
  if (loaded.code !== 0) {
    deps.err(
      `${launchctlFailure('bootstrap', loaded)}少し待ってから、もう一度 install してください\n`,
    );
    return 1;
  }
  deps.out(
    `入れました: ${job.paths.plist}\n` +
      `ログ: ${job.paths.stdoutLog} と ${job.paths.stderrLog}\n` +
      '状態は npm run autostart -- status で見られます\n',
  );
  return 0;
}

function uninstall(job: Job, deps: AutostartDeps): number {
  const unloaded = unload(job, deps);
  if (unloaded === 'failed') {
    deps.err(`外せませんでした。${job.paths.plist} は残しています\n`);
    return 1;
  }
  const removed = deps.removeFile(job.paths.plist);
  deps.out(
    unloaded === 'unloaded' || removed
      ? `外しました: ${job.paths.plist}\n`
      : '自動起動は入っていません。何もしませんでした\n',
  );
  return 0;
}

function status(job: Job, deps: AutostartDeps): number {
  const printed = deps.launchctl(['print', job.service]);
  if (printed.code === PRINT_NOT_LOADED) {
    deps.out(`自動起動は入っていません（${AUTOSTART_LABEL}）\n`);
    return 1;
  }
  if (printed.code !== 0) {
    deps.err(launchctlFailure('print', printed));
    return 1;
  }
  const lines = summarizePrint(printed.stdout);
  const indented = lines.map((line) => `  ${line}\n`).join('');
  deps.out(
    `${AUTOSTART_LABEL}\n${indented}ログ: ${job.paths.stdoutLog} と ${job.paths.stderrLog}\n`,
  );
  return 0;
}

/** 0 done, 1 failed or not loaded (status), 2 bad arguments. */
export function runAutostart(args: readonly string[], deps: AutostartDeps): number {
  const command = parseAutostartArgs(args);
  if (command === null) {
    deps.err(AUTOSTART_USAGE);
    return 2;
  }
  if (deps.platform !== 'darwin') {
    deps.err('自動起動は macOS の launchd だけに対応しています。何もしませんでした\n');
    return 1;
  }
  if (deps.uid === undefined) {
    deps.err('ユーザーの ID が取れません。何もしませんでした\n');
    return 1;
  }
  const domain = `gui/${String(deps.uid)}`;
  const job: Job = {
    domain,
    service: `${domain}/${AUTOSTART_LABEL}`,
    paths: autostartPaths(deps.home),
  };
  if (command === 'install') return install(job, deps);
  if (command === 'uninstall') return uninstall(job, deps);
  return status(job, deps);
}
