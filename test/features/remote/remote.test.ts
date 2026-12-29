import { fileURLToPath } from 'node:url'
import { spawn } from 'child_process'
import { RemoteHttpResolver } from '#/src/remote-http-interceptor'

const CHILD_PATH = fileURLToPath(new URL('./child.js', import.meta.url))

const child = spawn('node', [CHILD_PATH], {
  stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
})

const resolver = new RemoteHttpResolver({
  process: child,
})

beforeAll(() => {
  resolver.apply()
})

afterEach(() => {
  resolver.removeAllListeners()
})

afterAll(() => {
  if (!child.killed) {
    child.kill()
  }

  resolver.dispose()
})

it('intercepts an HTTP request made in a child process', async () => {
  resolver.on('request', ({ controller }) => {
    controller.respondWith(
      new Response(
        JSON.stringify({
          mockedFromParent: true,
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
          },
        }
      )
    )
  })

  child.send('make:request')

  const response = await new Promise((resolve, reject) => {
    child.addListener('message', (message) => {
      if (typeof message !== 'string' || !message.startsWith('done:')) {
        return
      }

      const [, responseString] = message.match(/^done:(.+)$/) || []

      try {
        resolve(JSON.parse(responseString))
      } catch {
        // Not this test's response: a later test's error payload
        // also arrives on this shared child process.
      }
    })
    child.addListener('error', reject)
    child.addListener('exit', reject)
  })

  expect(response).toEqual({ mockedFromParent: true })
})

it('supports "Response.error()" mocked in the parent process', async () => {
  resolver.on('request', ({ controller }) => {
    controller.respondWith(Response.error())
  })

  child.send('make:request')

  const result = await new Promise((resolve, reject) => {
    child.addListener('message', (message) => {
      if (typeof message !== 'string' || !message.startsWith('done:')) {
        return
      }

      resolve(message)
    })
    child.addListener('error', reject)
    child.addListener('exit', reject)
  })

  expect(result).toBe('done:error:TypeError')
})
