import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { app } from 'electron'

import { type AppSettings, defaultAppSettings } from '../shared/contracts'

export class SettingsStore {
  private readonly filePath = join(app.getPath('userData'), 'settings.json')

  async load(): Promise<AppSettings> {
    try {
      const content = await readFile(this.filePath, 'utf8')
      return normalizeSettings(JSON.parse(content))
    } catch {
      return defaultAppSettings()
    }
  }

  async save(settings: AppSettings): Promise<AppSettings> {
    const normalized = normalizeSettings(settings)
    await mkdir(app.getPath('userData'), { recursive: true })
    await writeFile(this.filePath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8')
    return normalized
  }
}

function normalizeSettings(value: unknown): AppSettings {
  const defaults = defaultAppSettings()
  if (!value || typeof value !== 'object') {
    return defaults
  }

  return {
    logsEnabled:
      typeof (value as { logsEnabled?: unknown }).logsEnabled === 'boolean'
        ? (value as { logsEnabled: boolean }).logsEnabled
        : defaults.logsEnabled,
    preferredPortPath:
      typeof (value as { preferredPortPath?: unknown }).preferredPortPath === 'string' &&
      (value as { preferredPortPath: string }).preferredPortPath.trim() !== ''
        ? (value as { preferredPortPath: string }).preferredPortPath
        : undefined
  }
}
