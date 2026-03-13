import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { join, resolve } from 'node:path'

import { app, BrowserWindow, clipboard, ipcMain, shell } from 'electron'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import {
  type AppSnapshot,
  type ExternalCommand,
  type LogEntry,
  type MacroDocument,
  type MacroStep,
  createDefaultMacro,
  createId,
  parseExternalCommand,
  validateMacroStep
} from '../shared/contracts'
import { MacroRunner } from './macro-runner'
import { MacroStore } from './macro-store'
import { SerialTransport } from './serial-transport'

class DesktopController {
  private mainWindow?: BrowserWindow
  private server?: Server
  private readonly logs: LogEntry[] = []
  private readonly pendingUrls: string[] = []
  private readonly macroStore = new MacroStore()
  private readonly transport = new SerialTransport()
  private readonly runner = new MacroRunner(this.transport)
  private macros: MacroDocument[] = []
  private ports = [] as Awaited<ReturnType<SerialTransport['listPorts']>>
  private quitting = false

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
    this.macros = await this.macroStore.loadAll()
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

    this.mainWindow = new BrowserWindow({
      width: 1440,
      height: 960,
      minWidth: 1200,
      minHeight: 780,
      show: false,
      autoHideMenuBar: true,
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

  enqueueUrl(url: string): void {
    this.pendingUrls.push(url)
    if (app.isReady()) {
      void this.flushPendingUrls()
    }
  }

  async flushPendingUrls(): Promise<void> {
    while (this.pendingUrls.length > 0) {
      const nextUrl = this.pendingUrls.shift()
      if (!nextUrl) {
        continue
      }
      try {
        await this.dispatchExternalCommand(parseExternalCommand(nextUrl))
      } catch (error) {
        this.pushLog({
          id: createId('log'),
          at: new Date().toISOString(),
          level: 'error',
          source: 'command',
          message: error instanceof Error ? error.message : 'Invalid external command'
        })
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
      logs: [...this.logs]
    }
  }

  async createMacro(): Promise<MacroDocument> {
    const macro = createDefaultMacro()
    macro.id = createId('macro')
    macro.name = 'New Macro'
    macro.steps = []
    return this.saveMacro(macro)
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
    await this.transport.connect(portPath)
    this.ports = await this.transport.listPorts()
    await this.broadcastSnapshot()
  }

  async disconnectPort(): Promise<void> {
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

  async copyLogs(): Promise<void> {
    clipboard.writeText(formatLogs(this.logs))
  }

  async dispatchExternalCommand(command: ExternalCommand): Promise<unknown> {
    this.pushLog({
      id: createId('log'),
      at: new Date().toISOString(),
      level: 'info',
      source: 'command',
      message: `Received ${command.action}${command.macroId ? `:${command.macroId}` : ''}`
    })

    switch (command.action) {
      case 'run':
        await this.runMacro(this.requireValue(command.macroId, 'macro is required'))
        return { ok: true }
      case 'toggle':
        await this.toggleMacro(this.requireValue(command.macroId, 'macro is required'))
        return { ok: true }
      case 'stop':
        await this.stopMacro()
        return { ok: true }
      case 'status':
        return this.getSnapshot()
    }
  }

  private registerIpc(): void {
    ipcMain.handle('app:getSnapshot', () => this.getSnapshot())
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
    ipcMain.handle('app:copyLogs', () => this.copyLogs())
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
}

function formatLogs(logs: LogEntry[]): string {
  const ordered = logs.slice().reverse()
  const body = ordered
    .map(
      (entry, index) =>
        `#${index + 1}\n[${entry.at}] ${entry.level.toUpperCase()} ${entry.source}\n${entry.message}`
    )
    .join('\n\n')

  return ordered.length > 0 ? `Switch2 logs (${ordered.length} entries)\n\n${body}` : 'Switch2 logs (0 entries)'
}

const controller = new DesktopController()
const gotLock = app.requestSingleInstanceLock()

if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, commandLine) => {
    const protocolUrl = commandLine.find((arg) => arg.startsWith('switch2://'))
    controller.createWindow()
    if (protocolUrl) {
      controller.enqueueUrl(protocolUrl)
    }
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
    app.setAsDefaultProtocolClient('switch2', process.execPath, [resolve(process.argv[1])])
  } else {
    app.setAsDefaultProtocolClient('switch2')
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
