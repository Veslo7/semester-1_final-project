/**
 * Объединяет параллельные обновления интерфейса и позволяет запросить
 * обязательное обновление после изменения данных на сервере.
 *
 * Обычный вызов повторно использует выполняющийся запрос. Принудительный
 * вызов ждёт его завершения и запускает новый запрос, чтобы не применить
 * результат, полученный до POST/PATCH.
 */
export class RefreshCoordinator {
  private currentRefresh: Promise<boolean> | null = null

  run(refresh: () => Promise<boolean>, force = false): Promise<boolean> {
    if (this.currentRefresh && !force) {
      return this.currentRefresh
    }

    const previousRefresh = this.currentRefresh
    const nextRefresh = previousRefresh
      ? previousRefresh.catch(() => false).then(refresh)
      : refresh()

    let trackedRefresh: Promise<boolean>
    trackedRefresh = nextRefresh.finally(() => {
      if (this.currentRefresh === trackedRefresh) {
        this.currentRefresh = null
      }
    })
    this.currentRefresh = trackedRefresh

    return trackedRefresh
  }
}
