import { describe, expect, it, vi } from 'vitest'
import { RefreshCoordinator } from '../src/ui/refresh-coordinator'

function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })

  return { promise, resolve, reject }
}

describe('RefreshCoordinator', () => {
  it('объединяет параллельные обычные обновления', async () => {
    const coordinator = new RefreshCoordinator()
    const deferred = createDeferred<boolean>()
    const refresh = vi.fn(() => deferred.promise)

    const first = coordinator.run(refresh)
    const second = coordinator.run(refresh)

    expect(second).toBe(first)
    expect(refresh).toHaveBeenCalledTimes(1)

    deferred.resolve(true)
    await expect(first).resolves.toBe(true)
  })

  it('после POST/PATCH ставит принудительное обновление после уже выполняющегося запроса', async () => {
    const coordinator = new RefreshCoordinator()
    const firstRefresh = createDeferred<boolean>()
    const refresh = vi
      .fn<() => Promise<boolean>>()
      .mockReturnValueOnce(firstRefresh.promise)
      .mockResolvedValueOnce(true)

    const initial = coordinator.run(refresh)
    const afterMutation = coordinator.run(refresh, true)

    expect(refresh).toHaveBeenCalledTimes(1)

    firstRefresh.resolve(false)
    await expect(initial).resolves.toBe(false)
    await expect(afterMutation).resolves.toBe(true)
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('не блокирует принудительное обновление, если предыдущий запрос завершился ошибкой', async () => {
    const coordinator = new RefreshCoordinator()
    const refresh = vi
      .fn<() => Promise<boolean>>()
      .mockRejectedValueOnce(new Error('Временная ошибка'))
      .mockResolvedValueOnce(true)

    const initial = coordinator.run(refresh)
    const afterMutation = coordinator.run(refresh, true)

    await expect(initial).rejects.toThrow('Временная ошибка')
    await expect(afterMutation).resolves.toBe(true)
    expect(refresh).toHaveBeenCalledTimes(2)
  })
})
