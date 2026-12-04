import { describe, expect, it } from 'vitest';
import {
  AUTOSTART_LABEL,
  autostartPaths,
  buildPlist,
  findNpm,
  hasUnsafeCharacter,
  parseAutostartArgs,
  summarizePrint,
  xmlEscape,
} from './autostart.ts';

const HOME = '/Users/tester';
const REPO = '/Users/tester/my-apps/conect-guild';
const LOG_DIR = `${HOME}/Library/Logs/conect-guild`;
const EXECUTABLES = new Set(['/opt/homebrew/bin/npm', '/opt/homebrew/bin/node']);
const ENV_PATH = `${REPO}/node_modules/.bin:/opt/homebrew/bin:/usr/bin:/bin`;

describe('parseAutostartArgs', () => {
  it.each(['install', 'uninstall', 'status'] as const)('takes %s', (command) => {
    expect(parseAutostartArgs([command])).toBe(command);
  });

  it.each([
    [[]],
    [['start']],
    [['Install']],
    [['install', 'status']],
    [['install', '--label', 'x']],
    [['--help']],
    [['']],
  ])('rejects %j', (args) => {
    expect(parseAutostartArgs(args)).toBeNull();
  });
});

describe('xmlEscape', () => {
  it('escapes the five XML characters', () => {
    expect(xmlEscape(`a&b<c>d"e'f`)).toBe('a&amp;b&lt;c&gt;d&quot;e&apos;f');
  });

  it('escapes & first, so an entity in the input is not left as one', () => {
    expect(xmlEscape('&lt;')).toBe('&amp;lt;');
  });

  it('leaves plain text and Japanese as they are', () => {
    expect(xmlEscape('/Users/山口/my apps')).toBe('/Users/山口/my apps');
  });
});

describe('findNpm', () => {
  const isExecutable = (path: string): boolean => EXECUTABLES.has(path);

  it('takes the first PATH folder that has both npm and node, skipping node_modules folders', () => {
    const withLocal = new Set([...EXECUTABLES, `${REPO}/node_modules/.bin/npm`]);
    expect(findNpm(ENV_PATH, (p) => withLocal.has(p))).toEqual({
      npm: '/opt/homebrew/bin/npm',
      binDir: '/opt/homebrew/bin',
    });
  });

  it('skips a folder with npm but no node', () => {
    const set = new Set(['/a/npm', ...EXECUTABLES]);
    expect(findNpm('/a:/opt/homebrew/bin', (p) => set.has(p))).toEqual({
      npm: '/opt/homebrew/bin/npm',
      binDir: '/opt/homebrew/bin',
    });
  });

  it('skips relative and empty PATH entries', () => {
    const set = new Set(['bin/npm', 'bin/node']);
    expect(findNpm(':bin:.', (p) => set.has(p))).toBeNull();
  });

  it('returns null without PATH or without npm', () => {
    expect(findNpm(undefined, isExecutable)).toBeNull();
    expect(findNpm('/usr/bin:/bin', isExecutable)).toBeNull();
  });
});

describe('buildPlist', () => {
  const paths = autostartPaths(HOME);
  const plist = buildPlist({
    npm: '/opt/homebrew/bin/npm',
    binDir: '/opt/homebrew/bin',
    repoRoot: REPO,
    paths,
  });

  it('runs npm run dev:all by its absolute path in the repository root', () => {
    expect(plist).toContain(
      [
        '  <key>ProgramArguments</key>',
        '  <array>',
        '    <string>/opt/homebrew/bin/npm</string>',
        '    <string>run</string>',
        '    <string>dev:all</string>',
        '  </array>',
      ].join('\n'),
    );
    expect(plist).toContain(`<key>WorkingDirectory</key>\n  <string>${REPO}</string>`);
  });

  it('starts at login, comes back after a stop and waits 30 seconds between starts', () => {
    expect(plist).toContain(`<key>Label</key>\n  <string>${AUTOSTART_LABEL}</string>`);
    expect(plist).toContain('<key>RunAtLoad</key>\n  <true/>');
    expect(plist).toContain('<key>KeepAlive</key>\n  <true/>');
    expect(plist).toContain('<key>ThrottleInterval</key>\n  <integer>30</integer>');
  });

  it('puts node and Homebrew before the launchd default PATH', () => {
    expect(plist).toContain(
      '<key>PATH</key>\n    <string>/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>',
    );
  });

  it('keeps node first when it is outside Homebrew', () => {
    const other = buildPlist({
      npm: '/Users/tester/.nvm/versions/node/v26/bin/npm',
      binDir: '/Users/tester/.nvm/versions/node/v26/bin',
      repoRoot: REPO,
      paths,
    });
    expect(other).toContain(
      '<string>/Users/tester/.nvm/versions/node/v26/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>',
    );
  });

  it('logs to ~/Library/Logs/conect-guild', () => {
    expect(plist).toContain(
      `<key>StandardOutPath</key>\n  <string>${LOG_DIR}/dev-all.log</string>`,
    );
    expect(plist).toContain(
      `<key>StandardErrorPath</key>\n  <string>${LOG_DIR}/dev-all.err.log</string>`,
    );
  });

  it('is a whole plist document', () => {
    expect(plist.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist')).toBe(true);
    expect(plist.endsWith('</dict>\n</plist>\n')).toBe(true);
  });
});

describe('buildPlist escaping', () => {
  it('escapes the values it puts in the XML', () => {
    const odd = buildPlist({
      npm: '/a&b/<npm>',
      binDir: '/a&b',
      repoRoot: '/r"s\'t',
      paths: autostartPaths('/h&<'),
    });
    expect(odd).toContain('<string>/a&amp;b/&lt;npm&gt;</string>');
    expect(odd).toContain('<string>/r&quot;s&apos;t</string>');
    expect(odd).toContain('<string>/h&amp;&lt;/Library/Logs/conect-guild/dev-all.log</string>');
    expect(odd).not.toContain('/a&b');
  });
});

describe('hasUnsafeCharacter', () => {
  it.each(['\n', '\t', '\r', '\u0000', '\u007f', '\u0085', '\uFFFE', '\uFFFF', '\uD800'])(
    'finds %j',
    (c) => {
      expect(hasUnsafeCharacter(['/ok', `/a${c}b`])).toBe(true);
    },
  );

  it('passes plain paths, spaces and Japanese', () => {
    expect(hasUnsafeCharacter(['/Users/山口/my apps', '/opt/homebrew/bin/npm', '/a/😀'])).toBe(
      false,
    );
  });
});

describe('summarizePrint', () => {
  it('keeps the state, pid, runs and last exit code lines', () => {
    const output = [
      `gui/501/${AUTOSTART_LABEL} = {`,
      '\tactive count = 1',
      '\tpath = /Users/tester/Library/LaunchAgents/x.plist',
      '\tstate = running',
      '\tenvironment = {',
      '\t\tPATH => /opt/homebrew/bin:/usr/bin',
      '\t}',
      '\truns = 3',
      '\tpid = 1234',
      '\tlast exit code = 1',
      '}',
    ].join('\n');
    expect(summarizePrint(output)).toEqual([
      'state = running',
      'runs = 3',
      'pid = 1234',
      'last exit code = 1',
    ]);
  });

  it('returns nothing for output without those lines', () => {
    expect(summarizePrint('')).toEqual([]);
  });
});
