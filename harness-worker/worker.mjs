import { timingSafeEqual } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'

const port = Number(process.env.KERNELBENCH_HARNESS_WORKER_PORT ?? 8080)
const secret = process.env.KERNELBENCH_HARNESS_WORKER_TOKEN ?? ''
const harnessRoot = process.env.AGNES_HARNESS_ROOT ?? '/opt/agnes-harness'
const workspace = process.env.KERNELBENCH_HARNESS_WORKSPACE ?? '/workspace'
const profile = process.env.AGNES_HARNESS_PROFILE ?? 'default'
const bundle = process.env.KERNELBENCH_HARNESS_BUNDLE ?? '/opt/kernelbench/harness-bundle.json'
const maxBodyBytes = 1_000_000
let busy = false

if (secret.length < 32) {
  throw new Error('KERNELBENCH_HARNESS_WORKER_TOKEN must be at least 32 characters.')
}

function authorized(request) {
  const supplied = request.headers.authorization ?? ''
  const expected = `Bearer ${secret}`
  const left = Buffer.from(supplied)
  const right = Buffer.from(expected)
  return left.length === right.length && timingSafeEqual(left, right)
}

async function readJson(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > maxBodyBytes) throw new Error('Request is too large.')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function runHarness(payload) {
  const { input, workflow_token, api_url, generator_selector, sys1_enabled, timeout_seconds } = payload
  if (!input || typeof input !== 'object' || typeof workflow_token !== 'string' ||
      typeof api_url !== 'string' || !api_url.startsWith('http') ||
      typeof generator_selector !== 'string' || !generator_selector.endsWith('/agnes-3.0-flash')) {
    throw new Error('Invalid Harness job configuration.')
  }
  const timeout = Number(timeout_seconds)
  if (!Number.isInteger(timeout) || timeout < 30 || timeout > 86400) {
    throw new Error('Invalid Harness job timeout.')
  }

  const cli = `${harnessRoot}/agnes.mjs`
  const args = [cli, 'run', '--profile', profile, '--bundle', bundle,
    '--input', '-', '--json', '--loop', 'kernelbench.optimization@0.1.0',
    '--model', `primary=${generator_selector}`, '--cwd', workspace]
  const child = spawn(process.env.NODE ?? 'node', args, {
    cwd: workspace,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '/root',
      AGH_HOME: process.env.AGH_HOME,
      KERNELBENCH_API_TOKEN: workflow_token,
      KERNELBENCH_API_URL: api_url,
      AGNES_GENERATOR_SELECTOR: generator_selector,
      KERNELBENCH_SYS1_ENABLED: sys1_enabled ? 'true' : 'false',
    },
    stdio: ['pipe', 'ignore', 'ignore'],
  })

  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      setTimeout(() => child.kill('SIGKILL'), 5000).unref()
      settled = true
      reject(new Error('Harness workflow timed out.'))
    }, timeout * 1000)
    child.once('error', (error) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        reject(error)
      }
    })
    child.once('close', (code) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        if (code === 0) resolve()
        else reject(new Error(`Harness exited with code ${code}.`))
      }
    })
    child.stdin.end(JSON.stringify(input))
  })
}

const server = createServer(async (request, response) => {
  response.setHeader('content-type', 'application/json')
  if (request.method === 'GET' && request.url === '/health') {
    response.writeHead(200).end(JSON.stringify({ status: 'ok', busy }))
    return
  }
  if (request.method !== 'POST' || request.url !== '/run') {
    response.writeHead(404).end(JSON.stringify({ detail: 'Not found.' }))
    return
  }
  if (!authorized(request)) {
    response.writeHead(401).end(JSON.stringify({ detail: 'Unauthorized.' }))
    return
  }
  if (busy) {
    response.writeHead(409).end(JSON.stringify({ detail: 'Harness worker is busy.' }))
    return
  }
  busy = true
  try {
    const payload = await readJson(request)
    await runHarness(payload)
    response.writeHead(200).end(JSON.stringify({ status: 'complete' }))
  } catch (error) {
    const status = error instanceof SyntaxError ? 400 : 502
    response.writeHead(status).end(JSON.stringify({ detail: error.message }))
  } finally {
    busy = false
  }
})

server.listen(port, '0.0.0.0')
