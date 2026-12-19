import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const backendDir = path.join(workspaceRoot, 'backend')
const pocketbaseExecutable = path.join(backendDir, 'pocketbase.exe')
const migrationsDir = path.join(backendDir, 'pb_migrations')
const hooksDir = path.join(backendDir, 'pb_hooks')

async function findAvailablePort() {
  const server = net.createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const { port } = server.address()
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  return port
}

export async function startPocketBase() {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'presenceqr-pb-test-'))
  const port = await findAvailablePort()
  const url = `http://127.0.0.1:${port}`
  const superuserEmail = 'test-admin@presenceqr.local'
  const superuserPassword = 'Test-only-Password-93!'

  execFileSync(pocketbaseExecutable, [
    'migrate',
    'up',
    '--dir',
    dataDir,
    '--migrationsDir',
    migrationsDir,
  ], { cwd: backendDir, stdio: 'pipe' })
  execFileSync(pocketbaseExecutable, [
    'superuser',
    'upsert',
    superuserEmail,
    superuserPassword,
    '--dir',
    dataDir,
  ], { cwd: backendDir, stdio: 'pipe' })

  let output = ''
  const child = spawn(pocketbaseExecutable, [
    'serve',
    '--http',
    `127.0.0.1:${port}`,
    '--dir',
    dataDir,
    '--migrationsDir',
    migrationsDir,
    '--hooksDir',
    hooksDir,
  ], { cwd: backendDir, stdio: ['ignore', 'pipe', 'pipe'] })

  child.stdout.setEncoding('utf8').on('data', (chunk) => { output += chunk })
  child.stderr.setEncoding('utf8').on('data', (chunk) => { output += chunk })

  function waitForExit() {
    if (child.exitCode !== null) return Promise.resolve()
    return new Promise((resolve) => child.once('exit', resolve))
  }

  try {
    const deadline = Date.now() + 20_000
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`PocketBase stopped during startup:\n${output}`)
      }
      try {
        const response = await fetch(`${url}/api/health`)
        if (response.ok) {
          return {
            url,
            dataDir,
            superuserEmail,
            superuserPassword,
            output: () => output,
            async stop() {
              if (child.exitCode === null) child.kill()
              await waitForExit()
              await rm(dataDir, { recursive: true, force: true })
            },
          }
        }
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
    throw new Error(`PocketBase did not become ready:\n${output}`)
  } catch (error) {
    if (child.exitCode === null) child.kill()
    await waitForExit()
    await rm(dataDir, { recursive: true, force: true })
    throw error
  }
}
