import { EventEmitter } from 'node:events'

import { SerialPort } from 'serialport'

import {
  type DevicePort,
  type FirmwareCommand,
  type FirmwareResponse,
  type LogEntry,
  type TransportState,
  createId,
  createRequestId,
  parseFirmwareResponse
} from '../shared/contracts'

type TransportEvents = {
  state: [state: TransportState]
  log: [entry: LogEntry]
  response: [response: FirmwareResponse]
}

export class SerialTransport extends EventEmitter<TransportEvents> {
  private port?: SerialPort
  private buffer = ''
  private firmwareReady = false
  private manuallyDisconnecting = false
  private state: TransportState = {
    connected: false,
    paired: false,
    portOpen: false
  }

  getSnapshot(): TransportState {
    return { ...this.state }
  }

  async listPorts(): Promise<DevicePort[]> {
    const ports = await SerialPort.list()
    return ports.map((port) => ({
      path: port.path,
      manufacturer: port.manufacturer,
      vendorId: port.vendorId,
      productId: port.productId
    }))
  }

  async connect(path: string): Promise<void> {
    await this.disconnect()

    const port = new SerialPort({ path, baudRate: 115200, autoOpen: false })
    port.on('data', (chunk) => this.handleChunk(chunk.toString('utf8')))
    port.on('error', (error) => this.setError(error.message))
    port.on('close', () => this.handleClose(path))

    await new Promise<void>((resolve, reject) => {
      port.open((error) => (error ? reject(error) : resolve()))
    })

    this.buffer = ''
    this.firmwareReady = false
    this.manuallyDisconnecting = false
    this.port = port
    this.state = { connected: false, paired: false, portOpen: true, portPath: path }
    this.emitState()
    this.emitLog('info', 'serial', `Connected to ${path}`)

    await this.waitForReady(5000)
    await this.send({ type: 'resetState', requestId: createRequestId() })
  }

  async disconnect(): Promise<void> {
    if (!this.port) {
      return
    }

    this.manuallyDisconnecting = true
    const port = this.port
    this.port = undefined
    this.buffer = ''
    this.firmwareReady = false

    await new Promise<void>((resolve) => {
      port.close(() => resolve())
    })

    this.state = { connected: false, paired: false, portOpen: false }
    this.emitState()
  }

  async send(command: FirmwareCommand): Promise<void> {
    if (!this.port?.isOpen) {
      throw new Error('Serial port is not connected')
    }

    const payload = `${JSON.stringify(command)}\n`
    await new Promise<void>((resolve, reject) => {
      this.port!.write(payload, (error) => {
        if (error) {
          reject(error)
          return
        }
        this.port!.drain((drainError) => (drainError ? reject(drainError) : resolve()))
      })
    })
    this.emitLog('info', 'serial', `→ ${payload.trim()}`)
  }

  async waitForState(
    predicate: (state: TransportState) => boolean,
    timeoutMs: number
  ): Promise<TransportState> {
    if (predicate(this.state)) {
      return this.getSnapshot()
    }

    return await new Promise<TransportState>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.off('state', onState)
        reject(new Error('Timed out waiting for device state'))
      }, timeoutMs)

      const onState = (state: TransportState) => {
        if (!predicate(state)) {
          return
        }
        clearTimeout(timeout)
        this.off('state', onState)
        resolve({ ...state })
      }

      this.on('state', onState)
    })
  }

  private async waitForReady(timeoutMs: number): Promise<void> {
    if (this.firmwareReady) {
      return
    }

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.off('response', onResponse)
        reject(new Error('Timed out waiting for firmware ready'))
      }, timeoutMs)

      const onResponse = (response: FirmwareResponse) => {
        if (response.type !== 'ready') {
          return
        }
        clearTimeout(timeout)
        this.off('response', onResponse)
        resolve()
      }

      this.on('response', onResponse)
    })
  }

  private handleChunk(chunk: string): void {
    this.buffer += chunk
    const lines = this.buffer.split(/\r?\n/)
    this.buffer = lines.pop() ?? ''

    for (const line of lines) {
      if (!line.trim()) {
        continue
      }
      this.emitLog('info', 'serial', `← ${line}`)
      const response = parseFirmwareResponse(line)
      if (!response) {
        continue
      }
      this.updateFromResponse(response)
      this.emit('response', response)
    }
  }

  private handleClose(path: string): void {
    const wasManual = this.manuallyDisconnecting
    this.manuallyDisconnecting = false
    this.firmwareReady = false
    this.state = { connected: false, paired: false, portOpen: false }
    this.emitState()
    if (!wasManual) {
      this.emitLog('error', 'serial', `Disconnected from ${path}`)
    }
  }

  private updateFromResponse(response: FirmwareResponse): void {
    if (response.type === 'ready') {
      this.firmwareReady = true
    }

    if (response.type === 'ready' || response.type === 'status' || response.type === 'event') {
      this.state = {
        ...this.state,
        connected: response.connected,
        paired: response.paired,
        portOpen: this.port?.isOpen ?? false,
        lastError: undefined
      }
      this.emitState()
      return
    }

    if (response.type === 'error') {
      this.state = { ...this.state, lastError: response.message }
      this.emitState()
    }
  }

  private setError(message: string): void {
    this.state = { ...this.state, lastError: message }
    this.emitState()
    this.emitLog('error', 'serial', message)
  }

  private emitState(): void {
    this.emit('state', this.getSnapshot())
  }

  private emitLog(level: LogEntry['level'], source: LogEntry['source'], message: string): void {
    this.emit('log', {
      id: createId('log'),
      at: new Date().toISOString(),
      level,
      source,
      message
    })
  }
}
