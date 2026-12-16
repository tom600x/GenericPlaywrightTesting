import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

test('agent installation reuses matching commits and never reuses a failed build', { skip: process.platform !== 'win32' }, t => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'runner-agent-install-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  const cache = path.join(root, 'cache');
  const bin = path.join(root, 'bin');
  const log = path.join(root, 'npm.log');
  mkdirSync(repo);
  mkdirSync(bin);
  writeFileSync(path.join(bin, 'npm.cmd'), [
    '@echo off',
    'if "%1"=="--version" (echo %FAKE_NPM_VERSION%& exit /b 0)',
    'echo %1 %2>>"%FAKE_NPM_LOG%"',
    'if "%1"=="run" if "%FAKE_FAIL_BUILD%"=="1" exit /b 2',
    'if "%1"=="ci" (mkdir node_modules\\@playwright\\test 2>nul& echo test>node_modules\\@playwright\\test\\cli.js& exit /b 0)',
    'if "%1"=="run" (',
    '  mkdir dist\\src 2>nul',
    '  echo test>dist\\src\\azure-test-plan.js',
    '  echo test>dist\\src\\cli.js',
    '  echo test>dist\\src\\generic.spec.js',
    '  exit /b 0',
    ')',
    'exit /b 3',
  ].join('\r\n'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q');
  writeFileSync(path.join(repo, 'package-lock.json'), '{"lockfileVersion":3}');
  writeFileSync(path.join(repo, 'source.txt'), 'first');
  git('add', '.');
  const commit = () => {
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  let version = commit();
  const script = path.resolve(__dirname, '..', '..', 'scripts', 'prepare-agent-install.ps1');
  const run = (fail = false, sourceVersion = version, npmVersion = '10.1.0') => {
    const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, FAKE_NPM_LOG: log, FAKE_FAIL_BUILD: fail ? '1' : '0', FAKE_NPM_VERSION: npmVersion };
    for (const key of Object.keys(env)) {
      if (key.toLowerCase() === 'psmodulepath') delete env[key];
    }
    env.PSModulePath = path.join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules');
    return spawnSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
      '-SourceDirectory', repo, '-SourceVersion', sourceVersion, '-CacheDirectory', cache,
    ], { encoding: 'utf8', env });
  };
  let result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Prepared installation/);
  result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Reusing installation/);
  assert.equal(readFileSync(log, 'utf8').trim().split(/\r?\n/).length, 2);

  writeFileSync(path.join(repo, 'source.txt'), 'second');
  git('add', 'source.txt');
  version = commit();
  result = run(true);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /npm run build failed/);
  result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Prepared installation/);
  assert.equal(readFileSync(log, 'utf8').trim().split(/\r?\n/).length, 6);

  writeFileSync(path.join(repo, 'package-lock.json'), '{"lockfileVersion":3,"modified":true}');
  result = run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /package-lock.json differs/);
  result = run(false, '0'.repeat(40));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /does not match/);
  git('add', 'package-lock.json');
  version = commit();
  result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Prepared installation/);
  result = run(false, version, '10.2.0');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Prepared installation/);
  assert.equal(readFileSync(log, 'utf8').trim().split(/\r?\n/).length, 10);
});
