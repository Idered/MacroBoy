import { EventEmitter } from 'node:events'

import {
  type FirmwareCommand,
  type LogEntry,
  type MacroDocument,
  type MacroStep,
  type RunnerState,
  createId
} from '../shared/contracts'
import { SerialTransport } from './serial-transport'

type RunnerEvents = {
  state: [state: RunnerState]
  log: [entry: LogEntry]
}

export class MacroRunner extends EventEmitter<RunnerEvents> {
  private token = 0
  private state: RunnerState = { status: 'idle' }

  constructor(private readonly transport: SerialTransport) {
    super()
  }

  getSnapshot(): RunnerState {
    return { ...this.state }
  }

  async run(macro: MacroDocument): Promise<void> {
    await this.stop()

    this.token += 1
    const runToken = this.token
    this.state = { status: 'running', macroId: macro.id, stepIndex: 0 }
    this.emitState()
    this.emitLog('info', `Running macro "${macro.name}"`)
    void this.executeMacro(macro, runToken)
  }

  async toggle(macro: MacroDocument): Promise<void> {
    if (this.state.status === 'running' && this.state.macroId === macro.id) {
      await this.stop()
      return
    }
    await this.run(macro)
  }

  async stop(): Promise<void> {
    this.token += 1
    const hadActiveMacro = this.state.status !== 'idle'
    if (hadActiveMacro) {
      this.state = { status: 'stopping', macroId: this.state.macroId }
      this.emitState()
    }

    try {
      await this.transport.send({ type: 'resetState', requestId: createId('req') })
    } catch {
      // ignore transport failures during shutdown
    }

    this.state = { status: 'idle' }
    this.emitState()
  }

  async step(macro: MacroDocument, stepId: string): Promise<void> {
    const stepIndex = macro.steps.findIndex((entry) => entry.id === stepId)
    if (stepIndex < 0) {
      throw new Error('Unknown macro step')
    }

    await this.stop()
    this.state = { status: 'running', macroId: macro.id, stepIndex }
    this.emitState()
    this.emitLog('info', `Previewing step in "${macro.name}"`)
    void this.executeStepPreview(macro.steps[stepIndex])
  }

  async sendDirectStep(step: MacroStep): Promise<void> {
    if (this.state.status === 'stopping' || (this.state.status === 'running' && this.state.macroId)) {
      await this.stop()
    }
    this.state = { status: 'running' }
    this.emitState()
    this.emitLog('info', `Sending direct command: ${describeStep(step)}`)

    try {
      await this.executeStep(step)
    } finally {
      this.state = { status: 'idle' }
      this.emitState()
    }
  }

  private async executeMacro(macro: MacroDocument, runToken: number): Promise<void> {
    try {
      do {
        for (let index = 0; index < macro.steps.length; index += 1) {
          this.ensureActive(runToken)
          this.state = { status: 'running', macroId: macro.id, stepIndex: index }
          this.emitState()
          await this.executeStep(macro.steps[index])
        }
        await this.transport.send({ type: 'resetState', requestId: createId('req') })
      } while (macro.playbackMode === 'loop' && runToken === this.token)
    } catch (error) {
      this.emitLog('error', error instanceof Error ? error.message : 'Macro execution failed')
    } finally {
      if (runToken === this.token) {
        this.state = { status: 'idle' }
        this.emitState()
        this.emitLog('info', `Macro "${macro.name}" stopped`)
      }
    }
  }

  private async executeStepPreview(step: MacroStep): Promise<void> {
    try {
      await this.executeStep(step)
      await this.transport.send({ type: 'resetState', requestId: createId('req') })
    } finally {
      this.state = { status: 'idle' }
      this.emitState()
    }
  }

  private async executeStep(step: MacroStep): Promise<void> {
    switch (step.type) {
      case 'press':
        await this.send({ type: 'press', requestId: createId('req'), input: step.input })
        return
      case 'release':
        await this.send({ type: 'release', requestId: createId('req'), input: step.input })
        return
      case 'wait':
        await new Promise((resolve) => setTimeout(resolve, step.durationMs))
        return
      case 'stick':
        await this.send({
          type: 'setStick',
          requestId: createId('req'),
          stick: step.stick,
          x: step.x,
          y: step.y
        })
        return
    }
  }

  private async send(command: FirmwareCommand): Promise<void> {
    await this.transport.send(command)
  }

  private ensureActive(token: number): void {
    if (token !== this.token) {
      throw new Error('Macro execution interrupted')
    }
  }

  private emitState(): void {
    this.emit('state', this.getSnapshot())
  }

  private emitLog(level: LogEntry['level'], message: string): void {
    this.emit('log', {
      id: createId('log'),
      at: new Date().toISOString(),
      level,
      source: 'runner',
      message
    })
  }
}

function describeStep(step: MacroStep): string {
  switch (step.type) {
    case 'press':
      return `press ${step.input}`
    case 'release':
      return `release ${step.input}`
    case 'wait':
      return `wait ${step.durationMs}ms`
    case 'stick':
      return `set ${step.stick} stick to (${step.x.toFixed(1)}, ${step.y.toFixed(1)})`
  }
}
