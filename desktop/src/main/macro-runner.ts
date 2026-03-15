import { EventEmitter } from 'node:events'

import {
  canRepeatStep,
  type FirmwareCommand,
  type LogEntry,
  type MacroDocument,
  type MacroStep,
  type RunnerState,
  createId,
  createRequestId,
  formatInputChord,
  stepIterationDuration
} from '../shared/contracts'
import { SerialTransport } from './serial-transport'

type RunnerEvents = {
  state: [state: RunnerState]
  log: [entry: LogEntry]
}

type StepTransition =
  | { type: 'call'; macroId: string }
  | { type: 'jump'; macroId: string }

export class MacroRunner extends EventEmitter<RunnerEvents> {
  private token = 0
  private state: RunnerState = { status: 'idle' }

  constructor(
    private readonly transport: SerialTransport,
    private readonly resolveMacro: (id: string) => MacroDocument | undefined
  ) {
    super()
  }

  getSnapshot(): RunnerState {
    return { ...this.state }
  }

  async run(macro: MacroDocument): Promise<void> {
    await this.stop()
    this.start(macro)
  }

  async toggle(macro: MacroDocument): Promise<void> {
    if (this.state.status === 'running' && this.state.macroId === macro.id) {
      await this.stop()
      return
    }

    if (this.state.status !== 'idle') {
      await this.stop()
    }

    this.start(macro)
  }

  async stop(): Promise<void> {
    this.token += 1
    const hadActiveMacro = this.state.status !== 'idle'
    if (hadActiveMacro) {
      this.state = { status: 'stopping', macroId: this.state.macroId }
      this.emitState()
    }

    try {
      await this.transport.send({ type: 'resetState', requestId: createRequestId() })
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
      const transition = await this.executeStep(step, true, this.token)
      if (transition) {
        const macro = this.resolveRequiredMacro(transition.macroId)
        if (transition.type === 'call') {
          await this.executeMacroInstance(macro, this.token, false)
        } else {
          await this.executeMacro(macro, this.token)
        }
      }
    } finally {
      this.state = { status: 'idle' }
      this.emitState()
    }
  }

  private async executeMacro(macro: MacroDocument, runToken: number): Promise<void> {
    let currentMacro = macro
    try {
      currentMacro = await this.executeMacroInstance(macro, runToken, true)
    } catch (error) {
      this.emitLog('error', error instanceof Error ? error.message : 'Macro execution failed')
    } finally {
      if (runToken === this.token) {
        this.state = { status: 'idle' }
        this.emitState()
        this.emitLog('info', `Macro "${currentMacro.name}" stopped`)
      }
    }
  }

  private async executeStepPreview(step: MacroStep): Promise<void> {
    try {
      const transition = await this.executeStep(step, true, this.token)
      if (transition) {
        const macro = this.resolveRequiredMacro(transition.macroId)
        if (transition.type === 'call') {
          await this.executeMacroInstance(macro, this.token, false)
        } else {
          await this.executeMacro(macro, this.token)
        }
        return
      }
      await this.transport.send({ type: 'resetState', requestId: createRequestId() })
    } finally {
      this.state = { status: 'idle' }
      this.emitState()
    }
  }

  private async executeStep(
    step: MacroStep,
    firstCycle: boolean,
    runToken: number
  ): Promise<StepTransition | null> {
    if (step.disabled) {
      return null
    }

    if (step.type === 'jump') {
      return { type: 'jump', macroId: step.macroId }
    }

    if (step.type === 'call') {
      return { type: 'call', macroId: step.macroId }
    }

    if (step.type === 'wait') {
      await this.delay(step.durationMs, runToken)
      return null
    }

    if (canRepeatStep(step) && step.repeatForMs && step.repeatForMs > 0) {
      const startedAt = Date.now()
      do {
        await this.executeStepOnce(step, firstCycle, runToken)
        if (step.type !== 'tap') {
          const remainingMs = step.repeatForMs - (Date.now() - startedAt)
          if (remainingMs > 0) {
            await this.delay(Math.min(stepIterationDuration(step), remainingMs), runToken)
          }
        }
      } while (Date.now() - startedAt < step.repeatForMs)
      return null
    }

    await this.executeStepOnce(step, firstCycle, runToken)
    return null
  }

  private async executeMacroInstance(
    macro: MacroDocument,
    runToken: number,
    allowLoop: boolean
  ): Promise<MacroDocument> {
    let currentMacro = macro
    let cycleIndex = 0

    while (runToken === this.token) {
      let redirectedMacro: MacroDocument | undefined
      for (let index = 0; index < currentMacro.steps.length; index += 1) {
        this.ensureActive(runToken)
        this.state = { status: 'running', macroId: currentMacro.id, stepIndex: index }
        this.emitState()
        const transition = await this.executeStep(currentMacro.steps[index], cycleIndex === 0, runToken)
        if (!transition) {
          continue
        }
        if (transition.type === 'call') {
          const calledMacro = this.resolveRequiredMacro(transition.macroId)
          this.emitLog('info', `Calling "${calledMacro.name}"`)
          await this.executeMacroInstance(calledMacro, runToken, false)
          this.emitLog('info', `Returned to "${currentMacro.name}"`)
          continue
        }
        redirectedMacro = this.resolveRequiredMacro(transition.macroId)
        this.emitLog('info', `Passing execution to "${redirectedMacro.name}"`)
        cycleIndex = 0
        break
      }
      if (redirectedMacro) {
        currentMacro = redirectedMacro
        continue
      }
      await this.transport.send({ type: 'resetState', requestId: createRequestId() })
      if (!allowLoop || currentMacro.playbackMode !== 'loop') {
        break
      }
      cycleIndex += 1
    }

    return currentMacro
  }

  private async executeStepOnce(
    step: Exclude<MacroStep, { type: 'wait' | 'jump' | 'call' }>,
    firstCycle: boolean,
    runToken: number
  ): Promise<void> {
    this.ensureActive(runToken)

    switch (step.type) {
      case 'press':
        await this.send({ type: 'press', requestId: createRequestId(), inputs: step.inputs })
        return
      case 'release':
        await this.send({ type: 'release', requestId: createRequestId(), inputs: step.inputs })
        return
      case 'tap':
        if (step.behavior === 'once' && !firstCycle) {
          return
        }
        await this.send({
          type: 'tap',
          requestId: createRequestId(),
          input: step.input
        })
        await this.delay(stepIterationDuration(step), runToken)
        return
      case 'stick':
        await this.send({
          type: 'setStick',
          requestId: createRequestId(),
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

  private start(macro: MacroDocument): void {
    this.token += 1
    const runToken = this.token
    this.state = { status: 'running', macroId: macro.id, stepIndex: 0 }
    this.emitState()
    this.emitLog('info', `Running macro "${macro.name}"`)
    void this.executeMacro(macro, runToken)
  }

  private resolveRequiredMacro(id: string): MacroDocument {
    const macro = this.resolveMacro(id)
    if (!macro) {
      throw new Error(`Unknown target macro: ${id}`)
    }
    return macro
  }

  private ensureActive(token: number): void {
    if (token !== this.token) {
      throw new Error('Macro execution interrupted')
    }
  }

  private async delay(durationMs: number, runToken: number): Promise<void> {
    this.ensureActive(runToken)
    await new Promise((resolve) => setTimeout(resolve, durationMs))
    this.ensureActive(runToken)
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
      return withRepeatSuffix(step, `press ${formatInputChord(step.inputs)}`)
    case 'release':
      return withRepeatSuffix(step, `release ${formatInputChord(step.inputs)}`)
    case 'tap':
      return withRepeatSuffix(
        step,
        step.behavior === 'once' ? `tap ${step.input} once` : `tap ${step.input}`
      )
    case 'wait':
      return `wait ${step.durationMs}ms`
    case 'stick':
      return withRepeatSuffix(
        step,
        `set ${step.stick} stick to (${step.x.toFixed(1)}, ${step.y.toFixed(1)})`
      )
    case 'jump':
      return `jump to ${step.macroId}`
    case 'call':
      return `run ${step.macroId} then return`
  }
}

function withRepeatSuffix(step: MacroStep, label: string): string {
  return canRepeatStep(step) && step.repeatForMs && step.repeatForMs > 0
    ? `${label} for ${step.repeatForMs}ms`
    : label
}
