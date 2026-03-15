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
export const TAP_BEHAVIORS = ['always', 'once'] as const
export const EXTERNAL_TAP_INPUTS = INPUTS
export const TAP_HOLD_MS = 30
export const TAP_POST_DELAY_MS = 30

export type ControllerInput = (typeof INPUTS)[number]
export type ControllerStick = (typeof STICKS)[number]
export type PlaybackMode = (typeof PLAYBACK_MODES)[number]
export type TapBehavior = (typeof TAP_BEHAVIORS)[number]
export type ExternalTapInput = (typeof EXTERNAL_TAP_INPUTS)[number]

interface MacroStepBase {
  id: string
  disabled: boolean
  repeatForMs?: number
}

export type MacroStep =
  | (MacroStepBase & { type: 'press'; inputs: ControllerInput[] })
  | (MacroStepBase & { type: 'release'; inputs: ControllerInput[] })
  | (MacroStepBase & { type: 'tap'; input: ControllerInput; behavior: TapBehavior })
  | (MacroStepBase & { type: 'wait'; durationMs: number })
  | (MacroStepBase & { type: 'stick'; stick: ControllerStick; x: number; y: number })
  | (MacroStepBase & { type: 'call'; macroId: string })
  | (MacroStepBase & { type: 'jump'; macroId: string })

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

export interface AppSettings {
  logsEnabled: boolean
  preferredPortPath?: string
}

export interface AppSnapshot {
  macros: MacroDocument[]
  ports: DevicePort[]
  transport: TransportState
  runner: RunnerState
  settings: AppSettings
  logs: LogEntry[]
}

export type WindowPlatform = 'darwin' | 'win32' | 'linux'
export type WindowControlAction = 'minimize' | 'toggleMaximize' | 'close'

export type FirmwareCommand =
  | { type: 'ping'; requestId: string }
  | { type: 'press'; requestId: string; inputs: ControllerInput[] }
  | { type: 'release'; requestId: string; inputs: ControllerInput[] }
  | { type: 'tap'; requestId: string; input: ControllerInput }
  | { type: 'setStick'; requestId: string; stick: ControllerStick; x: number; y: number }
  | { type: 'resetState'; requestId: string }

export type FirmwareResponse =
  | { type: 'ready'; protocolVersion: number; connected: boolean; paired: boolean }
  | { type: 'status'; connected: boolean; paired: boolean }
  | { type: 'ok'; requestId?: string; command?: string }
  | { type: 'error'; requestId?: string; command?: string; message: string }
  | { type: 'event'; name: string; connected: boolean; paired: boolean }

export type ExternalCommand =
  | { action: 'run'; macroId: string }
  | { action: 'toggle'; macroId: string }
  | { action: 'stop' | 'status' }
  | { action: 'tap'; input: ExternalTapInput }

export interface AppApi {
  getSnapshot(): Promise<AppSnapshot>
  getPlatform(): Promise<WindowPlatform>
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
  setLogsEnabled(enabled: boolean): Promise<void>
  setPreferredPortPath(path: string): Promise<void>
  copyLogs(): Promise<void>
  copyText(text: string): Promise<void>
  windowControl(action: WindowControlAction): Promise<void>
  onSnapshot(callback: (snapshot: AppSnapshot) => void): () => void
}

export function createId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`
}

export function createRequestId(): string {
  return `req_${Math.random().toString(36).slice(2, 10)}`
}

export function createEmptyMacro(): MacroDocument {
  return {
    id: createId('macro'),
    name: 'New Macro',
    tags: [],
    playbackMode: 'once',
    steps: []
  }
}

export function defaultAppSettings(): AppSettings {
  return {
    logsEnabled: true,
    preferredPortPath: undefined
  }
}

export function createPairMacro(): MacroDocument {
  return {
    id: createId('macro'),
    name: 'Pair Controller',
    tags: [],
    playbackMode: 'once',
    steps: [
      { id: createId('step'), type: 'press', inputs: ['L', 'R'], disabled: false },
      { id: createId('step'), type: 'wait', durationMs: 200, disabled: false },
      { id: createId('step'), type: 'release', inputs: ['L', 'R'], disabled: false }
    ]
  }
}

export function isBuiltInPairMacro(macro: MacroDocument): boolean {
  const signature = macro.steps
    .map((step) => {
      if (step.type === 'wait') {
        return `wait:${step.durationMs}`
      }
      if (step.type === 'stick') {
        return `stick:${step.stick}:${step.x}:${step.y}`
      }
      if (step.type === 'jump') {
        return `jump:${step.macroId}`
      }
      if (step.type === 'call') {
        return `call:${step.macroId}`
      }
      if (step.type === 'press' || step.type === 'release') {
        return `${step.type}:${formatInputChord(step.inputs)}`
      }
      return `${step.type}:${step.input}`
    })
    .join('|')

  return (
    (macro.name === 'Pair Joy-Con' &&
      (signature === 'press:SL|press:SR|wait:200|release:SL|release:SR' ||
        signature === 'press:SL + SR|wait:200|release:SL + SR')) ||
    (macro.name === 'Pair Controller' &&
      (signature === 'press:L|press:R|wait:200|release:L|release:R' ||
        signature === 'press:L + R|wait:200|release:L + R'))
  )
}

export function normalizeControllerInputs(inputs: readonly ControllerInput[]): ControllerInput[] {
  const selected = new Set(inputs)
  return INPUTS.filter((input) => selected.has(input))
}

export function formatInputChord(inputs: readonly ControllerInput[]): string {
  return normalizeControllerInputs([...inputs]).join(' + ')
}

export function canRepeatStep(step: MacroStep): boolean {
  return step.type !== 'wait' && step.type !== 'jump' && step.type !== 'call'
}

export function stepIterationDuration(step: MacroStep): number {
  if (step.type === 'wait') {
    return step.durationMs
  }
  if (step.type === 'tap') {
    return TAP_HOLD_MS + TAP_POST_DELAY_MS
  }
  if (step.type === 'jump') {
    return 0
  }
  if (step.type === 'call') {
    return 0
  }
  return 100
}

export function stepDuration(step: MacroStep): number {
  if (canRepeatStep(step) && step.repeatForMs && step.repeatForMs > 0) {
    return step.repeatForMs
  }
  return stepIterationDuration(step)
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
  if (!['run', 'toggle', 'stop', 'status', 'tap'].includes(action)) {
    throw new Error(`unsupported action: ${action}`)
  }

  if (action === 'run' || action === 'toggle') {
    return {
      action,
      macroId: asString(url.searchParams.get('macro'), 'macro')
    }
  }

  if (action === 'tap') {
    return {
      action,
      input: asExternalTapInput(url.searchParams.get('key'))
    }
  }

  return { action: action as 'stop' | 'status' }
}

export function buildExternalCommandUrl(command: ExternalCommand): string {
  const url = new URL(`macroboy://${command.action}`)
  if ('macroId' in command) {
    url.searchParams.set('macro', command.macroId)
  }
  if ('input' in command) {
    url.searchParams.set('key', command.input)
  }
  return url.toString()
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
  const disabled = asBoolean(value.disabled ?? false, 'step.disabled')
  const repeatForMs = asOptionalDuration(value.repeatForMs, 'step.repeatForMs')

  if (type === 'press' || type === 'release') {
    return { id, type, inputs: asStepInputs(value), disabled, repeatForMs }
  }
  if (type === 'tap') {
    return {
      id,
      type,
      input: asInput(value.input, 'step.input'),
      behavior: asTapBehavior(value.behavior ?? 'always'),
      disabled,
      repeatForMs
    }
  }
  if (type === 'wait') {
    return {
      id,
      type,
      durationMs: Math.max(0, Math.round(asNumber(value.durationMs, 'step.durationMs'))),
      disabled
    }
  }
  if (type === 'stick') {
    return {
      id,
      type,
      stick: asStick(value.stick, 'step.stick'),
      x: clampStick(asNumber(value.x, 'step.x')),
      y: clampStick(asNumber(value.y, 'step.y')),
      disabled,
      repeatForMs
    }
  }
  if (type === 'jump' || type === 'call') {
    return {
      id,
      type,
      macroId: asString(value.macroId, 'step.macroId'),
      disabled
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

function asBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new Error(`${field} must be a boolean`)
  }
  return value
}

function asOptionalDuration(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined
  }
  return Math.max(0, Math.round(asNumber(value, field)))
}

function asPlaybackMode(value: unknown): PlaybackMode {
  if (!PLAYBACK_MODES.includes(value as PlaybackMode)) {
    throw new Error('playbackMode must be once or loop')
  }
  return value as PlaybackMode
}

function asTapBehavior(value: unknown): TapBehavior {
  if (!TAP_BEHAVIORS.includes(value as TapBehavior)) {
    throw new Error('step.behavior must be always or once')
  }
  return value as TapBehavior
}

function asInput(value: unknown, field: string): ControllerInput {
  if (!INPUTS.includes(value as ControllerInput)) {
    throw new Error(`${field} must be a valid controller input`)
  }
  return value as ControllerInput
}

function asStepInputs(value: Record<string, unknown>): ControllerInput[] {
  if (Array.isArray(value.inputs)) {
    return asInputArray(value.inputs, 'step.inputs')
  }
  if ('input' in value) {
    return [asInput(value.input, 'step.input')]
  }
  throw new Error('step.inputs must be a non-empty array')
}

function asInputArray(value: unknown, field: string): ControllerInput[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${field} must be a non-empty array`)
  }
  return normalizeControllerInputs(value.map((entry, index) => asInput(entry, `${field}[${index}]`)))
}

function asStick(value: unknown, field: string): ControllerStick {
  if (!STICKS.includes(value as ControllerStick)) {
    throw new Error(`${field} must be left or right`)
  }
  return value as ControllerStick
}

function asExternalTapInput(value: unknown): ExternalTapInput {
  const normalized = asString(value, 'key').toUpperCase()
  if (!EXTERNAL_TAP_INPUTS.includes(normalized as ExternalTapInput)) {
    throw new Error(`key must be one of ${EXTERNAL_TAP_INPUTS.join(', ')}`)
  }
  return normalized as ExternalTapInput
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

function isErrorResponse(value: Record<string, any>): value is { type: 'error'; message: string } {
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
