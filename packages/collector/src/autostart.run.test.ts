import { describe, expect, it } from 'vitest';
import {
  AUTOSTART_LABEL,
  runAutostart,
  type AutostartDeps,
  type LaunchctlResult,
} from './autostart.ts';

// Issue #344: install / uninstall / status with the plist folder and launchctl replaced by fakes.

const HOME = '/Users/tester';
const REPO = '/Users/tester/my-apps/conect-guild';
const PLIST_PATH = `${HOME}/Library/LaunchAgents/${AUTOSTART_LABEL}.plist`;
const LOG_DIR = `${HOME}/Library/Logs/conect-guild`;
const EXECUTABLES = new Set(['/opt/homebrew/bin/npm', '/opt/homebrew/bin/node']);
const ENV_PATH = `${REPO}/node_modules/.bin:/opt/homebrew/bin:/usr/bin:/bin`;

interface Fake {
  readonly deps: AutostartDeps;
  readonly calls: string[][];
  readonly files: Map<string, string>;
  readonly dirs: string[];
  readonly out: string[];
  readonly err: string[];
}

function fake(
  options: {
    readonly platform?: string;
    /** null: no user id. */
    readonly uid?: number | null;
    /** null: no PATH. */
    readonly envPath?: string | null;
    readonly launchctl?: (args: readonly string[]) => LaunchctlResult;
    readonly existing?: readonly string[];
    readonly repoRoot?: string;
    readonly failWrite?: boolean;
  } = {},
): Fake {
  const calls: string[][] = [];
  const files = new Map<string, string>((options.existing ?? []).map((p) => [p, 'old']));
  const dirs: string[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const ok: LaunchctlResult = { code: 0, stdout: '', stderr: '' };
  const deps: AutostartDeps = {
    platform: options.platform ?? 'darwin',
    uid: options.uid === null ? undefined : (options.uid ?? 501),
    home: HOME,
    repoRoot: options.repoRoot ?? REPO,
    envPath: options.envPath === null ? undefined : (options.envPath ?? ENV_PATH),
    isExecutable: (path) => EXECUTABLES.has(path),
    makeDir: (dir) => {
      dirs.push(dir);
    },
    writeFile: (path, content) => {
      if (options.failWrite === true) throw new Error('ENOSPC');
      files.set(path, content);
    },
    removeFile: (path) => files.delete(path),
    renameFile: (from, to) => {
      const content = files.get(from);
      if (content === undefined) throw new Error(`no ${from}`);
      files.set(to, content);
      files.delete(from);
    },
    launchctl: (args) => {
      calls.push([...args]);
      return options.launchctl?.(args) ?? ok;
    },
    out: (text) => out.push(text),
    err: (text) => err.push(text),
  };
  return { deps, calls, files, dirs, out, err };
}

describe('runAutostart', () => {
  it('stops on bad arguments with the usage and touches nothing', () => {
    const f = fake();
    expect(runAutostart(['start'], f.deps)).toBe(2);
    expect(f.err.join('')).toContain('npm run autostart -- install');
    expect(f.calls).toEqual([]);
    expect(f.files.size).toBe(0);
  });

  it.each(['linux', 'win32'])('does nothing on %s', (platform) => {
    const f = fake({ platform });
    expect(runAutostart(['install'], f.deps)).toBe(1);
    expect(f.err.join('')).toContain('macOS');
    expect(f.calls).toEqual([]);
    expect(f.files.size).toBe(0);
    expect(f.dirs).toEqual([]);
  });

  it('stops without a user id', () => {
    const f = fake({ uid: null });
    expect(runAutostart(['install'], f.deps)).toBe(1);
    expect(f.calls).toEqual([]);
    expect(f.files.size).toBe(0);
  });
});

describe('runAutostart install', () => {
  it('writes the plist, makes the log folder and reloads the job', () => {
    const f = fake();
    expect(runAutostart(['install'], f.deps)).toBe(0);
    expect(f.dirs).toEqual([`${HOME}/Library/LaunchAgents`, LOG_DIR]);
    expect(f.files.get(PLIST_PATH)).toContain('<string>/opt/homebrew/bin/npm</string>');
    expect([...f.files.keys()]).toEqual([PLIST_PATH]);
    expect(f.calls).toEqual([
      ['bootout', `gui/501/${AUTOSTART_LABEL}`],
      ['bootstrap', 'gui/501', PLIST_PATH],
    ]);
    expect(f.out.join('')).toContain(`${LOG_DIR}/dev-all.log`);
  });

  it('replaces a plist that is already there', () => {
    const f = fake({ existing: [PLIST_PATH] });
    expect(runAutostart(['install'], f.deps)).toBe(0);
    expect(f.files.get(PLIST_PATH)).not.toBe('old');
  });

  it('goes on when the job was not loaded (bootout fails)', () => {
    const f = fake({
      launchctl: (args) =>
        args[0] === 'bootout'
          ? { code: 3, stdout: '', stderr: 'Boot-out failed: 3: No such process' }
          : { code: 0, stdout: '', stderr: '' },
    });
    expect(runAutostart(['install'], f.deps)).toBe(0);
    expect(f.calls).toHaveLength(2);
  });
});

describe('runAutostart install failures', () => {
  it('fails when bootstrap fails, and says so', () => {
    const f = fake({
      launchctl: (args) =>
        args[0] === 'bootstrap'
          ? { code: 5, stdout: '', stderr: 'Bootstrap failed: 5: Input/output error' }
          : { code: 0, stdout: '', stderr: '' },
    });
    expect(runAutostart(['install'], f.deps)).toBe(1);
    expect(f.err.join('')).toContain('Input/output error');
  });

  it('stops without writing when bootout fails for another reason', () => {
    const f = fake({
      existing: [PLIST_PATH],
      launchctl: () => ({ code: 1, stdout: '', stderr: 'Operation not permitted' }),
    });
    expect(runAutostart(['install'], f.deps)).toBe(1);
    expect(f.err.join('')).toContain('Operation not permitted');
    expect(f.files.get(PLIST_PATH)).toBe('old');
    expect([...f.files.keys()]).toEqual([PLIST_PATH]);
    expect(f.calls).toEqual([['bootout', `gui/501/${AUTOSTART_LABEL}`]]);
  });

  it('leaves the running job alone when the new plist cannot be written', () => {
    const f = fake({ existing: [PLIST_PATH], failWrite: true });
    expect(() => runAutostart(['install'], f.deps)).toThrow('ENOSPC');
    expect(f.calls).toEqual([]);
    expect(f.files.get(PLIST_PATH)).toBe('old');
  });

  it('takes 113 from bootout as a failure (only 3 means not loaded there)', () => {
    const f = fake({
      existing: [PLIST_PATH],
      launchctl: () => ({ code: 113, stdout: '', stderr: 'Could not find service' }),
    });
    expect(runAutostart(['install'], f.deps)).toBe(1);
    expect(f.files.get(PLIST_PATH)).toBe('old');
    expect(f.calls).toHaveLength(1);
  });

  it('stops before anything when a path has a control character', () => {
    const f = fake({ repoRoot: `${REPO}\uFFFF` });
    expect(runAutostart(['install'], f.deps)).toBe(1);
    expect(f.err.join('')).toContain('制御文字');
    expect(f.files.size).toBe(0);
    expect(f.calls).toEqual([]);
  });

  it('stops before writing anything when npm is not on PATH', () => {
    const f = fake({ envPath: '/usr/bin:/bin' });
    expect(runAutostart(['install'], f.deps)).toBe(1);
    expect(f.err.join('')).toContain('npm');
    expect(f.files.size).toBe(0);
    expect(f.calls).toEqual([]);
  });
});

describe('runAutostart uninstall', () => {
  it('unloads the job and removes the plist', () => {
    const f = fake({ existing: [PLIST_PATH] });
    expect(runAutostart(['uninstall'], f.deps)).toBe(0);
    expect(f.calls).toEqual([['bootout', `gui/501/${AUTOSTART_LABEL}`]]);
    expect(f.files.has(PLIST_PATH)).toBe(false);
  });

  it('keeps the plist and fails when bootout fails for another reason', () => {
    const f = fake({
      existing: [PLIST_PATH],
      launchctl: () => ({ code: 1, stdout: '', stderr: 'Operation not permitted' }),
    });
    expect(runAutostart(['uninstall'], f.deps)).toBe(1);
    expect(f.files.get(PLIST_PATH)).toBe('old');
    expect(f.err.join('')).toContain('Operation not permitted');
  });

  it('removes a leftover plist of a job that is not loaded', () => {
    const f = fake({
      existing: [PLIST_PATH],
      launchctl: () => ({ code: 3, stdout: '', stderr: '' }),
    });
    expect(runAutostart(['uninstall'], f.deps)).toBe(0);
    expect(f.files.has(PLIST_PATH)).toBe(false);
    expect(f.out.join('')).toContain('外しました');
  });

  it('succeeds when nothing was installed', () => {
    const f = fake({
      launchctl: () => ({ code: 3, stdout: '', stderr: 'Boot-out failed: 3: No such process' }),
    });
    expect(runAutostart(['uninstall'], f.deps)).toBe(0);
    expect(f.out.join('')).toContain('入っていません');
  });
});

describe('runAutostart status', () => {
  it('prints the main lines of launchctl print', () => {
    const f = fake({
      existing: [PLIST_PATH],
      launchctl: () => ({
        code: 0,
        stdout: '\tstate = running\n\tpid = 42\n\tPATH => /x\n',
        stderr: '',
      }),
    });
    expect(runAutostart(['status'], f.deps)).toBe(0);
    expect(f.calls).toEqual([['print', `gui/501/${AUTOSTART_LABEL}`]]);
    const text = f.out.join('');
    expect(text).toContain('state = running');
    expect(text).toContain('pid = 42');
    expect(text).not.toContain('PATH');
  });

  it('says it is not loaded when launchctl print fails', () => {
    const f = fake({ launchctl: () => ({ code: 113, stdout: '', stderr: 'not found' }) });
    expect(runAutostart(['status'], f.deps)).toBe(1);
    expect(f.out.join('')).toContain('入っていません');
  });

  it('takes 3 from print as a failure (only 113 means not loaded there)', () => {
    const f = fake({ launchctl: () => ({ code: 3, stdout: '', stderr: 'No such process' }) });
    expect(runAutostart(['status'], f.deps)).toBe(1);
    expect(f.err.join('')).toContain('No such process');
    expect(f.out.join('')).not.toContain('入っていません');
  });

  it('reports other launchctl print failures instead of saying not loaded', () => {
    const f = fake({
      launchctl: () => ({ code: 1, stdout: '', stderr: 'Operation not permitted' }),
    });
    expect(runAutostart(['status'], f.deps)).toBe(1);
    expect(f.err.join('')).toContain('Operation not permitted');
    expect(f.out.join('')).not.toContain('入っていません');
  });
});
