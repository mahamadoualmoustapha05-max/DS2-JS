import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

function pythonCommand() {
  const localVenv = process.platform === 'win32'
    ? path.join(root, '.venv', 'Scripts', 'python.exe')
    : path.join(root, '.venv', 'bin', 'python')
  if (existsSync(localVenv)) return { command: localVenv, args: [] }
  return { command: process.platform === 'win32' ? 'py' : 'python3', args: process.platform === 'win32' ? ['-3'] : [] }
}

test('synthetic generators and training helpers pass their Python unit suite', () => {
  const python = pythonCommand()
  const result = spawnSync(
    python.command,
    [...python.args, '-m', 'unittest', 'discover', '-s', 'ml/tests', '-v'],
    { cwd: root, encoding: 'utf8' },
  )

  assert.equal(
    result.status,
    0,
    `Python AI unit tests failed.\n${result.stdout}\n${result.stderr}`,
  )
})
