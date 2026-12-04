import { spawnSync } from 'node:child_process';
import {
  accessSync,
  constants,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { SETTINGS_ROOT } from '@conect-guild/snapshot/settingsFile';
import { runAutostart } from './autostart.ts';

// Issue #344: `npm run autostart -- install | uninstall | status`. The only side effects are
// the plist under ~/Library/LaunchAgents, the log folder and `/bin/launchctl` (no shell).

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

process.exitCode = runAutostart(process.argv.slice(2), {
  platform: process.platform,
  uid: process.getuid?.(),
  home: homedir(),
  repoRoot: SETTINGS_ROOT,
  envPath: process.env.PATH,
  isExecutable,
  makeDir: (dir) => {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  },
  writeFile: (path, content) => {
    writeFileSync(path, content, { mode: 0o644 });
  },
  removeFile: (path) => {
    if (statSync(path, { throwIfNoEntry: false }) === undefined) return false;
    rmSync(path);
    return true;
  },
  renameFile: (from, to) => {
    renameSync(from, to);
  },
  launchctl: (args) => {
    const result = spawnSync('/bin/launchctl', args, { encoding: 'utf8' });
    if (result.error !== undefined) return { code: 1, stdout: '', stderr: result.error.message };
    return { code: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
  },
  out: (text) => {
    process.stdout.write(text);
  },
  err: (text) => {
    process.stderr.write(text);
  },
});
