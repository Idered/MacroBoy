import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { join, resolve } from 'node:path'

import { app, BrowserWindow, clipboard, ipcMain, shell } from 'electron'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import {
  type AppSnapshot,
  type AppSettings,
  type ExternalCommand,
  type LogEntry,
  type MacroDocument,
  type MacroStep,
  type WindowControlAction,
  type WindowPlatform,
  createEmptyMacro,
  createPairMacro,
  createId,
  defaultAppSettings,
  isBuiltInPairMacro,
  parseExternalCommand,
  validateMacroStep
} from '../shared/contracts'
import { MacroRunner } from './macro-runner'
import { MacroStore } from './macro-store'
import { SettingsStore } from './settings-store'
import { SerialTransport } from './serial-transport'

class DesktopController {
  private mainWindow?: BrowserWindow
  private server?: Server
  private readonly logs: LogEntry[] = []
  private readonly pendingUrls: PendingUrl[] = []
  private readonly macroStore = new MacroStore()
  private readonly settingsStore = new SettingsStore()
  private readonly transport = new SerialTransport()
  private readonly runner = new MacroRunner(this.transport, (id) =>
    this.macros.find((macro) => macro.id === id)
  )
  private settings: AppSettings = defaultAppSettings()
  private macros: MacroDocument[] = []
  private ports = [] as Awaited<ReturnType<SerialTransport['listPorts']>>
  private quitting = false
  private connectToken = 0
  private lastWindowPresentation?: WindowPresentation

  constructor() {
    this.transport.on('state', () => void this.broadcastSnapshot())
    this.transport.on('log', (entry) => this.pushLog(entry))
    this.runner.on('state', () => void this.broadcastSnapshot())
    this.runner.on('log', (entry) => this.pushLog(entry))
  }

  isQuitting(): boolean {
    return this.quitting
  }

  async init(): Promise<void> {
    this.settings = await this.settingsStore.load()
    this.macros = (await this.macroStore.loadAll()).filter((macro) => !isBuiltInPairMacro(macro))
    this.ports = await this.transport.listPorts()
    this.registerIpc()
    this.startCommandServer()
  }

  createWindow(): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.show()
      this.mainWindow.focus()
      return
    }

    const isMac = process.platform === 'darwin'
    this.mainWindow = new BrowserWindow({
      width: 1440,
      height: 960,
      minWidth: 1200,
      minHeight: 780,
      show: false,
      autoHideMenuBar: true,
      frame: isMac,
      titleBarStyle: isMac ? 'hiddenInset' : undefined,
      title: 'Switch2 Desktop',
      ...(process.platform === 'linux' ? { icon } : {}),
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        sandbox: false
      }
    })

    this.mainWindow.on('ready-to-show', () => {
      this.mainWindow?.show()
    })

    this.mainWindow.on('show', () => this.rememberWindowPresentation())
    this.mainWindow.on('hide', () => this.rememberWindowPresentation())
    this.mainWindow.on('focus', () => this.rememberWindowPresentation())
    this.mainWindow.on('blur', () => this.rememberWindowPresentation())
    this.mainWindow.on('minimize', () => this.rememberWindowPresentation())
    this.mainWindow.on('restore', () => this.rememberWindowPresentation())
    this.mainWindow.on('close', (event) => {
      if (this.quitting) {
        return
      }
      event.preventDefault()
      this.mainWindow?.hide()
    })

    this.mainWindow.webContents.on('did-finish-load', () => {
      void this.broadcastSnapshot()
    })

    this.mainWindow.webContents.setWindowOpenHandler((details) => {
      void shell.openExternal(details.url)
      return { action: 'deny' }
    })

    if (is.dev && process.env.ELECTRON_RENDERER_URL) {
      void this.mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
    } else {
      void this.mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
    }
    this.rememberWindowPresentation()
  }

  async shutdown(): Promise<void> {
    this.quitting = true
    await this.runner.stop()
    await this.transport.disconnect()
    await new Promise<void>((resolveShutdown) => {
      if (!this.server) {
        resolveShutdown()
        return
      }
      this.server.close(() => resolveShutdown())
      this.server = undefined
    })
  }

  enqueueUrl(url: string, presentation = this.captureWindowPresentation()): void {
    this.pendingUrls.push({ url, presentation })
    if (app.isReady()) {
      void this.flushPendingUrls()
    }
  }

  async flushPendingUrls(): Promise<void> {
    while (this.pendingUrls.length > 0) {
      const next = this.pendingUrls.shift()
      if (!next) {
        continue
      }
      try {
        await this.dispatchExternalCommand(parseExternalCommand(next.url))
      } catch (error) {
        this.pushLog({
          id: createId('log'),
          at: new Date().toISOString(),
          level: 'error',
          source: 'command',
          message: error instanceof Error ? error.message : 'Invalid external command'
        })
      } finally {
        this.restoreWindowPresentation(next.presentation)
      }
    }
  }

  async getSnapshot(): Promise<AppSnapshot> {
    this.ports = await this.transport.listPorts()
    return {
      macros: [...this.macros],
      ports: [...this.ports],
      transport: this.transport.getSnapshot(),
      runner: this.runner.getSnapshot(),
      settings: { ...this.settings },
      logs: [...this.logs]
    }
  }

  getPlatform(): WindowPlatform {
    return process.platform as WindowPlatform
  }

  async createMacro(): Promise<MacroDocument> {
    return this.saveMacro(createEmptyMacro())
  }

  async saveMacro(macro: MacroDocument): Promise<MacroDocument> {
    const saved = await this.macroStore.save(macro)
    this.replaceMacro(saved)
    await this.broadcastSnapshot()
    return saved
  }

  async duplicateMacro(id: string): Promise<MacroDocument> {
    const duplicated = await this.macroStore.duplicate(id)
    this.replaceMacro(duplicated)
    await this.broadcastSnapshot()
    return duplicated
  }

  async deleteMacro(id: string): Promise<void> {
    await this.macroStore.delete(id)
    this.macros = this.macros.filter((macro) => macro.id !== id)
    await this.broadcastSnapshot()
  }

  async importMacro(): Promise<MacroDocument | null> {
    const imported = await this.macroStore.importMacro()
    if (!imported) {
      return null
    }
    this.replaceMacro(imported)
    await this.broadcastSnapshot()
    return imported
  }

  async exportMacro(id: string): Promise<void> {
    await this.macroStore.exportMacro(this.requireMacro(id))
  }

  async connectPort(portPath: string): Promise<void> {
    this.connectToken += 1
    const connectToken = this.connectToken
    await this.transport.connect(portPath)
    this.ports = await this.transport.listPorts()
    await this.broadcastSnapshot()
    void this.runPairMacroWhenConnected(connectToken)
  }

  async disconnectPort(): Promise<void> {
    this.connectToken += 1
    await this.runner.stop()
    await this.transport.disconnect()
    await this.broadcastSnapshot()
  }

  async runMacro(id: string): Promise<void> {
    await this.runner.run(this.requireMacro(id))
    await this.broadcastSnapshot()
  }

  async toggleMacro(id: string): Promise<void> {
    await this.runner.toggle(this.requireMacro(id))
    await this.broadcastSnapshot()
  }

  async stopMacro(): Promise<void> {
    await this.runner.stop()
    await this.broadcastSnapshot()
  }

  async stepMacro(id: string, stepId: string): Promise<void> {
    await this.runner.step(this.requireMacro(id), stepId)
    await this.broadcastSnapshot()
  }

  async sendDirectStep(step: MacroStep): Promise<void> {
    await this.runner.sendDirectStep(step)
    await this.broadcastSnapshot()
  }

  async clearLogs(): Promise<void> {
    this.logs.length = 0
    await this.broadcastSnapshot()
  }

  async setLogsEnabled(enabled: boolean): Promise<void> {
    this.settings = await this.settingsStore.save({ ...this.settings, logsEnabled: enabled })
    if (!enabled) {
      this.logs.length = 0
    }
    await this.broadcastSnapshot()
  }

  async setPreferredPortPath(path: string): Promise<void> {
    this.settings = await this.settingsStore.save({
      ...this.settings,
      preferredPortPath: path.trim() === '' ? undefined : path
    })
    await this.broadcastSnapshot()
  }

  async copyLogs(): Promise<void> {
    clipboard.writeText(formatLogs(this.logs))
  }

  async copyText(text: string): Promise<void> {
    clipboard.writeText(text)
  }

  windowControl(action: WindowControlAction): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      return
    }

    switch (action) {
      case 'minimize':
        this.mainWindow.minimize()
        return
      case 'toggleMaximize':
        if (this.mainWindow.isMaximized()) {
          this.mainWindow.unmaximize()
        } else {
          this.mainWindow.maximize()
        }
        return
      case 'close':
        this.mainWindow.close()
    }
  }

  async dispatchExternalCommand(command: ExternalCommand): Promise<unknown> {
    this.pushLog({
      id: createId('log'),
      at: new Date().toISOString(),
      level: 'info',
      source: 'command',
      message: `Received ${formatExternalCommand(command)}`
    })

    switch (command.action) {
      case 'run':
        await this.runMacro(command.macroId)
        return { ok: true }
      case 'toggle':
        await this.toggleMacro(command.macroId)
        return { ok: true }
      case 'stop':
        await this.stopMacro()
        return { ok: true }
      case 'status':
        return this.getSnapshot()
      case 'tap':
        await this.sendDirectStep({
          id: createId('step'),
          type: 'tap',
          input: command.input,
          behavior: 'always',
          disabled: false
        })
        return { ok: true }
    }
  }

  private registerIpc(): void {
    ipcMain.handle('app:getSnapshot', () => this.getSnapshot())
    ipcMain.handle('app:getPlatform', () => this.getPlatform())
    ipcMain.handle('app:createMacro', () => this.createMacro())
    ipcMain.handle('app:saveMacro', (_event, macro: MacroDocument) => this.saveMacro(macro))
    ipcMain.handle('app:duplicateMacro', (_event, id: string) => this.duplicateMacro(id))
    ipcMain.handle('app:deleteMacro', (_event, id: string) => this.deleteMacro(id))
    ipcMain.handle('app:importMacro', () => this.importMacro())
    ipcMain.handle('app:exportMacro', (_event, id: string) => this.exportMacro(id))
    ipcMain.handle('app:listPorts', () => this.transport.listPorts())
    ipcMain.handle('app:connectPort', (_event, portPath: string) => this.connectPort(portPath))
    ipcMain.handle('app:disconnectPort', () => this.disconnectPort())
    ipcMain.handle('app:runMacro', (_event, id: string) => this.runMacro(id))
    ipcMain.handle('app:toggleMacro', (_event, id: string) => this.toggleMacro(id))
    ipcMain.handle('app:stopMacro', () => this.stopMacro())
    ipcMain.handle('app:stepMacro', (_event, id: string, stepId: string) =>
      this.stepMacro(id, stepId)
    )
    ipcMain.handle('app:sendDirectStep', (_event, step: unknown) =>
      this.sendDirectStep(validateMacroStep(step))
    )
    ipcMain.handle('app:clearLogs', () => this.clearLogs())
    ipcMain.handle('app:setLogsEnabled', (_event, enabled: boolean) => this.setLogsEnabled(enabled))
    ipcMain.handle('app:setPreferredPortPath', (_event, path: string) =>
      this.setPreferredPortPath(path)
    )
    ipcMain.handle('app:copyLogs', () => this.copyLogs())
    ipcMain.handle('app:copyText', (_event, text: string) => this.copyText(text))
    ipcMain.handle('app:windowControl', (_event, action: WindowControlAction) =>
      this.windowControl(action)
    )
  }

  private startCommandServer(): void {
    if (this.server) {
      return
    }
    this.server = createServer(async (request, response) => {
      try {
        await this.handleHttp(request, response)
      } catch (error) {
        this.respondJson(response, 500, {
          error: error instanceof Error ? error.message : 'Unexpected error'
        })
      }
    })
    this.server.listen(4567, '127.0.0.1')
  }

  private async handleHttp(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1:4567')

    if (request.method === 'GET' && url.pathname === '/health') {
      this.respondJson(response, 200, { ok: true })
      return
    }
    if (request.method === 'GET' && url.pathname === '/status') {
      this.respondJson(response, 200, await this.getSnapshot())
      return
    }

    const body = await this.readBody(request)
    if (request.method === 'POST' && url.pathname === '/run') {
      await this.dispatchExternalCommand({
        action: 'run',
        macroId: this.requireValue(body.macro, 'macro is required')
      })
      this.respondJson(response, 200, { ok: true })
      return
    }
    if (request.method === 'POST' && url.pathname === '/toggle') {
      await this.dispatchExternalCommand({
        action: 'toggle',
        macroId: this.requireValue(body.macro, 'macro is required')
      })
      this.respondJson(response, 200, { ok: true })
      return
    }
    if (request.method === 'POST' && url.pathname === '/stop') {
      await this.dispatchExternalCommand({ action: 'stop' })
      this.respondJson(response, 200, { ok: true })
      return
    }
    if (request.method === 'POST' && url.pathname === '/tap') {
      const key = this.requireValue(body.key ?? body.input, 'key is required')
      await this.dispatchExternalCommand(
        parseExternalCommand(`macroboy://tap?key=${encodeURIComponent(key)}`)
      )
      this.respondJson(response, 200, { ok: true })
      return
    }

    this.respondJson(response, 404, { error: 'Not found' })
  }

  private async readBody(request: IncomingMessage): Promise<Record<string, string>> {
    const chunks: Buffer[] = []
    for await (const chunk of request) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }
    if (chunks.length === 0) {
      return {}
    }

    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, string>
    } catch {
      throw new Error('invalid JSON request body')
    }
  }

  private respondJson(response: ServerResponse, statusCode: number, payload: unknown): void {
    response.statusCode = statusCode
    response.setHeader('Content-Type', 'application/json')
    response.end(`${JSON.stringify(payload)}\n`)
  }

  private requireMacro(id: string): MacroDocument {
    const macro = this.macros.find((entry) => entry.id === id)
    if (!macro) {
      throw new Error(`Unknown macro: ${id}`)
    }
    return macro
  }

  private requireValue(value: string | undefined, message: string): string {
    if (!value) {
      throw new Error(message)
    }
    return value
  }

  private replaceMacro(macro: MacroDocument): void {
    const index = this.macros.findIndex((entry) => entry.id === macro.id)
    if (index >= 0) {
      this.macros[index] = macro
      return
    }
    this.macros.push(macro)
    this.macros.sort((left, right) => left.name.localeCompare(right.name))
  }

  private pushLog(entry: LogEntry): void {
    if (!this.settings.logsEnabled) {
      return
    }
    this.logs.unshift(entry)
    this.logs.splice(200)
    void this.broadcastSnapshot()
  }

  private async broadcastSnapshot(): Promise<void> {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      return
    }
    this.mainWindow.webContents.send('app:snapshot', await this.getSnapshot())
  }

  private async runPairMacroWhenConnected(connectToken: number): Promise<void> {
    try {
      this.pushLog({
        id: createId('log'),
        at: new Date().toISOString(),
        level: 'info',
        source: 'app',
        message: 'Waiting for Switch connection before auto-pair'
      })
      await this.transport.waitForState((state) => state.connected, 30000)
      if (connectToken !== this.connectToken) {
        return
      }
      this.pushLog({
        id: createId('log'),
        at: new Date().toISOString(),
        level: 'info',
        source: 'app',
        message: 'Switch connected, waiting 1000ms before auto-pair'
      })
      await delay(1000)
      const state = this.transport.getSnapshot()
      if (
        connectToken !== this.connectToken ||
        !state.portOpen ||
        !state.connected ||
        state.paired
      ) {
        return
      }
      this.pushLog({
        id: createId('log'),
        at: new Date().toISOString(),
        level: 'info',
        source: 'app',
        message: 'Running auto-pair sequence'
      })
      await this.runner.run(createPairMacro())
      await this.broadcastSnapshot()
    } catch (error) {
      if (connectToken !== this.connectToken) {
        return
      }
      this.pushLog({
        id: createId('log'),
        at: new Date().toISOString(),
        level: 'error',
        source: 'app',
        message: error instanceof Error ? error.message : 'Auto-pair failed'
      })
    }
  }

  private captureWindowPresentation(): WindowPresentation | undefined {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      return this.lastWindowPresentation
    }
    return {
      visible: this.mainWindow.isVisible(),
      focused: this.mainWindow.isFocused(),
      minimized: this.mainWindow.isMinimized()
    }
  }

  private rememberWindowPresentation(): void {
    const presentation = this.captureWindowPresentation()
    if (presentation) {
      this.lastWindowPresentation = presentation
    }
  }

  private restoreWindowPresentation(presentation?: WindowPresentation): void {
    if (!presentation || !this.mainWindow || this.mainWindow.isDestroyed()) {
      return
    }

    if (!presentation.visible) {
      if (process.platform === 'darwin') {
        app.hide()
      } else {
        this.mainWindow.hide()
      }
      return
    }

    if (presentation.minimized) {
      this.mainWindow.minimize()
      return
    }

    if (!this.mainWindow.isVisible()) {
      if (typeof this.mainWindow.showInactive === 'function' && !presentation.focused) {
        this.mainWindow.showInactive()
      } else {
        this.mainWindow.show()
      }
    }

    if (presentation.focused) {
      this.mainWindow.focus()
    } else if (this.mainWindow.isFocused()) {
      this.mainWindow.blur()
    }
  }
}

type PendingUrl = {
  url: string
  presentation?: WindowPresentation
}

type WindowPresentation = {
  visible: boolean
  focused: boolean
  minimized: boolean
}

function formatLogs(logs: LogEntry[]): string {
  const ordered = logs.slice().reverse()
  const body = ordered
    .map(
      (entry, index) =>
        `#${index + 1}\n[${entry.at}] ${entry.level.toUpperCase()} ${entry.source}\n${entry.message}`
    )
    .join('\n\n')

  return ordered.length > 0
    ? `Switch2 logs (${ordered.length} entries)\n\n${body}`
    : 'Switch2 logs (0 entries)'
}

function formatExternalCommand(command: ExternalCommand): string {
  switch (command.action) {
    case 'run':
    case 'toggle':
      return `${command.action}:${command.macroId}`
    case 'tap':
      return `tap:${command.input}`
    case 'stop':
    case 'status':
      return command.action
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

const controller = new DesktopController()
const gotLock = app.requestSingleInstanceLock()

if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, commandLine) => {
    const protocolUrl = commandLine.find((arg) => arg.startsWith('macroboy://'))
    if (protocolUrl) {
      controller.enqueueUrl(protocolUrl)
      return
    }
    controller.createWindow()
  })
}

app.on('open-url', (event, url) => {
  event.preventDefault()
  controller.enqueueUrl(url)
})

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('dev.switch2.desktop')
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient('macroboy', process.execPath, [resolve(process.argv[1])])
  } else {
    app.setAsDefaultProtocolClient('macroboy')
  }

  await controller.init()
  controller.createWindow()
  await controller.flushPendingUrls()
})

app.on('activate', () => {
  controller.createWindow()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', (event) => {
  if (controller.isQuitting()) {
    return
  }
  event.preventDefault()
  void controller.shutdown().finally(() => app.exit(0))
})
