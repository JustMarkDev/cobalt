import { expect, test } from 'bun:test'
import { Effect } from 'effect'

test('runServer turns a typed failure into a plain error at the boundary', async () => {
  const { runServer } = await import('./runtime')
  const { InvalidInput } = await import('./errors')
  await expect(
    runServer(Effect.fail(new InvalidInput({ field: 'sha' }))),
  ).rejects.toThrow('sha is not valid')
})
