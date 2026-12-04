import cron, { ScheduledTask } from 'node-cron'
import { loadCustomConfig } from '../config/loader'
import { ListUpdateSchedule } from '../config/schema'
import { refreshBlockyLists } from './blockyService'

let scheduledTask: ScheduledTask | null = null
let lastRunAt: string | null = null
let lastResult: { ok: boolean; message: string } | null = null
let refreshInProgress = false

export function configureListUpdateSchedule(schedule: ListUpdateSchedule): void {
  if (scheduledTask) {
    scheduledTask.stop()
    void scheduledTask.destroy()
    scheduledTask = null
  }

  if (!schedule.enabled) return

  scheduledTask = cron.schedule(schedule.cronExpression, () => {
    void runListRefresh()
  }, {
    name: 'blocky-list-refresh',
    noOverlap: true,
  })
  console.log(`[lists] Scheduled refresh enabled: ${schedule.cronExpression}`)
}

export function startListUpdateScheduler(): void {
  configureListUpdateSchedule(loadCustomConfig().listUpdateSchedule)
}

export async function runListRefresh(): Promise<{ ok: boolean; message: string; refreshedAt: string }> {
  if (refreshInProgress) {
    return { ok: false, message: 'A list refresh is already in progress', refreshedAt: lastRunAt ?? new Date().toISOString() }
  }

  refreshInProgress = true
  lastRunAt = new Date().toISOString()
  try {
    lastResult = await refreshBlockyLists()
    return { ...lastResult, refreshedAt: lastRunAt }
  } finally {
    refreshInProgress = false
  }
}

export function getListUpdateStatus() {
  const schedule = loadCustomConfig().listUpdateSchedule
  return {
    schedule,
    running: refreshInProgress,
    lastRunAt,
    lastResult,
    nextRunAt: schedule.enabled ? scheduledTask?.getNextRun()?.toISOString() ?? null : null,
  }
}