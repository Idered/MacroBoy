export const INPUTS = [
  'A',
  'B',
  'X',
  'Y',
  'L',
  'R',
  'ZL',
  'ZR',
  'PLUS',
  'MINUS',
  'HOME',
  'CAPTURE',
  'SL',
  'SR',
  'UP',
  'DOWN',
  'LEFT',
  'RIGHT'
] as const

export const STICKS = ['left', 'right'] as const
export const PLAYBACK_MODES = ['once', 'loop'] as const

export type ControllerInput = (typeof INPUTS)[number]
export type ControllerStick = (typeof STICKS)[number]
export type PlaybackMode = (typeof PLAYBACK_MODES)[number]

export type MacroStep =
  | { id: string; type: 'press'; input: ControllerInput }
  | { id: string; type: 'release'; input: ControllerInput }
  | { id: string; type: 'wait'; durationMs: number }
  | { id: string; type: 'stick'; stick: ControllerStick; x: number; y: number }

export interface MacroDocument {
  id: string
  name: string
  tags: string[]
  playbackMode: PlaybackMode
  steps: MacroStep[]
}

export interface DevicePort {
  path: string
  manufacturer?: string
  vendorId?: string
  productId?: string
}

export interface TransportState {
  connected: boolean
  paired: boolean
  portOpen: boolean
  portPath?: string
  lastError?: string
}

export interface RunnerState {
  status: 'idle' | 'running' | 'stopping'
  macroId?: string
  stepIndex?: number
}

export interface LogEntry {
  id: string
  at: string
  level: 'info' | 'error'
  source: 'app' | 'serial' | 'runner' | 'command'
  message: string
}

export interface AppSnapshot {
  macros: MacroDocument[]
  ports: DevicePort[]
  transport: TransportState
  runner: RunnerState
  logs: LogEntry[]
}

export type FirmwareCommand =
  | { type: 'hello'; requestId: string }
  | { type: 'status'; requestId: string }
  | { type: 'ping'; requestId: string }
  | { type: 'press'; requestId: string; input: ControllerInput }
  | { type: 'release'; requestId: string; input: ControllerInput }
  | { type: 'setStick'; requestId: string; stick: ControllerStick; x: number; y: number }
  | { type: 'resetState'; requestId: string }

export type FirmwareResponse =
  | { type: 'ready'; protocolVersion: number; connected: boolean; paired: boolean }
  | { type: 'status'; connected: boolean; paired: boolean }
  | { type: 'ok'; requestId?: string; command?: string }
  | { type: 'error'; requestId?: string; command?: string; message: string }
  | { type: 'event'; name: string; connected: boolean; paired: boolean }

export interface ExternalCommand {
  action: 'run' | 'toggle' | 'stop' | 'status'
  macroId?: string
}

export interface AppApi {
  getSnapshot(): Promise<AppSnapshot>
  createMacro(): Promise<MacroDocument>
  saveMacro(macro: MacroDocument): Promise<MacroDocument>
  duplicateMacro(id: string): Promise<MacroDocument>
  deleteMacro(id: string): Promise<void>
  importMacro(): Promise<MacroDocument | null>
  exportMacro(id: string): Promise<void>
  listPorts(): Promise<DevicePort[]>
  connectPort(path: string): Promise<void>
  disconnectPort(): Promise<void>
  runMacro(id: string): Promise<void>
  toggleMacro(id: string): Promise<void>
  stopMacro(): Promise<void>
  stepMacro(id: string, stepId: string): Promise<void>
  sendDirectStep(step: MacroStep): Promise<void>
  clearLogs(): Promise<void>
  copyLogs(): Promise<void>
  onSnapshot(callback: (snapshot: AppSnapshot) => void): () => void
}

export function createId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`
}

export function createDefaultMacro(): MacroDocument {
  return {
    id: createId('macro'),
    name: 'Pair Joy-Con',
    tags: ['sample'],
    playbackMode: 'once',
    steps: [
      { id: createId('step'), type: 'press', input: 'SL' },
      { id: createId('step'), type: 'press', input: 'SR' },
      { id: createId('step'), type: 'wait', durationMs: 200 },
      { id: createId('step'), type: 'release', input: 'SL' },
      { id: createId('step'), type: 'release', input: 'SR' }
    ]
  }
}

export function stepDuration(step: MacroStep): number {
  return step.type === 'wait' ? step.durationMs : 100
}

export function cloneMacro(macro: MacroDocument): MacroDocument {
  return JSON.parse(JSON.stringify(macro)) as MacroDocument
}

export function validateMacroDocument(value: unknown): MacroDocument {
  if (!isObject(value)) {
    throw new Error('macro must be an object')
  }
  if (!Array.isArray(value.steps)) {
    throw new Error('steps must be an array')
  }

  return {
    id: asString(value.id, 'id'),
    name: asString(value.name, 'name'),
    tags: asStringArray(value.tags ?? [], 'tags'),
    playbackMode: asPlaybackMode(value.playbackMode),
    steps: value.steps.map(validateStep)
  }
}

export function validateMacroStep(value: unknown): MacroStep {
  return validateStep(value)
}

export function parseExternalCommand(rawUrl: string): ExternalCommand {
  const url = new URL(rawUrl)
  const action = url.hostname
  if (!['run', 'toggle', 'stop', 'status'].includes(action)) {
    throw new Error(`unsupported action: ${action}`)
  }

  const macroId = url.searchParams.get('macro') ?? undefined
  if ((action === 'run' || action === 'toggle') && !macroId) {
    throw new Error('macro query parameter is required')
  }

  return {
    action: action as ExternalCommand['action'],
    macroId
  }
}

export function parseFirmwareResponse(line: string): FirmwareResponse | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(line)
  } catch {
    return null
  }
  if (!isObject(parsed) || typeof parsed.type !== 'string') {
    return null
  }

  switch (parsed.type) {
    case 'ready':
      return isReadyResponse(parsed) ? (parsed as FirmwareResponse) : null
    case 'status':
      return isStatusResponse(parsed) ? (parsed as FirmwareResponse) : null
    case 'ok':
      return parsed as FirmwareResponse
    case 'error':
      return isErrorResponse(parsed) ? (parsed as FirmwareResponse) : null
    case 'event':
      return isEventResponse(parsed) ? (parsed as FirmwareResponse) : null
    default:
      return null
  }
}

function validateStep(value: unknown): MacroStep {
  if (!isObject(value)) {
    throw new Error('step must be an object')
  }

  const id = asString(value.id, 'step.id')
  const type = asString(value.type, 'step.type')

  if (type === 'press' || type === 'release') {
    return { id, type, input: asInput(value.input, 'step.input') }
  }
  if (type === 'wait') {
    return {
      id,
      type,
      durationMs: Math.max(0, Math.round(asNumber(value.durationMs, 'step.durationMs')))
    }
  }
  if (type === 'stick') {
    return {
      id,
      type,
      stick: asStick(value.stick, 'step.stick'),
      x: clampStick(asNumber(value.x, 'step.x')),
      y: clampStick(asNumber(value.y, 'step.y'))
    }
  }

  throw new Error(`unsupported step type: ${type}`)
}

function isObject(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${field} must be a non-empty string`)
  }
  return value
}

function asStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
    throw new Error(`${field} must be a string array`)
  }
  return value
}

function asPlaybackMode(value: unknown): PlaybackMode {
  if (!PLAYBACK_MODES.includes(value as PlaybackMode)) {
    throw new Error('playbackMode must be once or loop')
  }
  return value as PlaybackMode
}

function asInput(value: unknown, field: string): ControllerInput {
  if (!INPUTS.includes(value as ControllerInput)) {
    throw new Error(`${field} must be a valid controller input`)
  }
  return value as ControllerInput
}

function asStick(value: unknown, field: string): ControllerStick {
  if (!STICKS.includes(value as ControllerStick)) {
    throw new Error(`${field} must be left or right`)
  }
  return value as ControllerStick
}

function asNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new Error(`${field} must be a number`)
  }
  return value
}

function isConnectionState(
  value: Record<string, any>
): value is { connected: boolean; paired: boolean } {
  return typeof value.connected === 'boolean' && typeof value.paired === 'boolean'
}

function isReadyResponse(
  value: Record<string, any>
): value is { type: 'ready'; protocolVersion: number; connected: boolean; paired: boolean } {
  return typeof value.protocolVersion === 'number' && isConnectionState(value)
}

function isStatusResponse(
  value: Record<string, any>
): value is { type: 'status'; connected: boolean; paired: boolean } {
  return isConnectionState(value)
}

function isErrorResponse(
  value: Record<string, any>
): value is { type: 'error'; message: string } {
  return typeof value.message === 'string'
}

function isEventResponse(
  value: Record<string, any>
): value is { type: 'event'; name: string; connected: boolean; paired: boolean } {
  return typeof value.name === 'string' && isConnectionState(value)
}

function clampStick(value: number): number {
  return Math.max(-1, Math.min(1, value))
}
