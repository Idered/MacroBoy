import { Cpu, Download, Play, Plus, RotateCcw, Rows3, Square, StepForward, Trash2, Upload } from 'lucide-react'

import {
  type AppSnapshot,
  type ControllerStick,
  type MacroDocument,
  type MacroStep,
  INPUTS,
  createId,
  stepDuration
} from '@shared/contracts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { InspectorPanel, RunLog } from '@/components/macro-sidepanels'

interface MacroWorkbenchProps {
  snapshot: AppSnapshot
  selectedMacro?: MacroDocument
  selectedStep?: MacroStep
  selectedPortPath: string
  onSelectMacro: (macro: MacroDocument) => void
  onSelectStep: (stepId: string) => void
  onSelectPort: (value: string) => void
  onRefreshPorts: () => Promise<void>
  onUpdateMacro: (transform: (macro: MacroDocument) => MacroDocument) => Promise<void>
  onUpdateStep: (transform: (step: MacroStep) => MacroStep) => Promise<void>
  onAddStep: (type: MacroStep['type']) => Promise<void>
  onRemoveStep: () => Promise<void>
}

export function MacroWorkbench(props: MacroWorkbenchProps): React.JSX.Element {
  const {
    snapshot,
    selectedMacro,
    selectedStep,
    selectedPortPath,
    onSelectMacro,
    onSelectStep,
    onSelectPort,
    onRefreshPorts,
    onUpdateMacro,
    onUpdateStep,
    onAddStep,
    onRemoveStep
  } = props

  return (
    <div className="min-h-screen p-4 md:p-6">
      <div className="mx-auto flex max-w-[1600px] flex-col gap-4">
        <TopBar snapshot={snapshot} selectedPortPath={selectedPortPath} onRefreshPorts={onRefreshPorts} onSelectPort={onSelectPort} />
        <DirectControls transport={snapshot.transport} />
        <div className="grid gap-4 xl:grid-cols-[300px_minmax(0,1fr)_340px]">
          <MacroLibrary macros={snapshot.macros} selectedMacroId={selectedMacro?.id} onSelectMacro={onSelectMacro} />
          <MacroEditor
            selectedMacro={selectedMacro}
            selectedStep={selectedStep}
            runnerStatus={snapshot.runner.status}
            onSelectStep={onSelectStep}
            onAddStep={onAddStep}
            onRemoveStep={onRemoveStep}
          />
          <InspectorPanel selectedMacro={selectedMacro} selectedStep={selectedStep} onUpdateMacro={onUpdateMacro} onUpdateStep={onUpdateStep} />
        </div>
        <RunLog logs={snapshot.logs} lastError={snapshot.transport.lastError} />
      </div>
    </div>
  )
}

function DirectControls(props: { transport: AppSnapshot['transport'] }): React.JSX.Element {
  const { transport } = props
  const disabled = !transport.portOpen

  async function sendStep(step: MacroStep): Promise<void> {
    await window.switch2.sendDirectStep(step)
  }

  async function tapInput(input: (typeof INPUTS)[number]): Promise<void> {
    await sendStep({ id: createId('manual'), type: 'press', input })
    await sendStep({ id: createId('manual'), type: 'wait', durationMs: 60 })
    await sendStep({ id: createId('manual'), type: 'release', input })
  }

  async function flickStick(stick: ControllerStick, x: number, y: number): Promise<void> {
    await window.switch2.sendDirectStep({
      id: createId('manual'),
      type: 'stick',
      stick,
      x,
      y
    })
    await window.switch2.sendDirectStep({
      id: createId('manual'),
      type: 'wait',
      durationMs: 60
    })
    await window.switch2.sendDirectStep({
      id: createId('manual'),
      type: 'stick',
      stick,
      x: 0,
      y: 0
    })
  }

  return (
    <Card className="border-white/60 bg-card/90 shadow-xl shadow-sky-950/5 backdrop-blur">
      <CardHeader className="gap-4">
        <div className="flex flex-col gap-1">
          <CardTitle>Direct Controls</CardTitle>
          <CardDescription>
            One click sends a command immediately. Inputs tap automatically, and stick actions snap back to center after the move.
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          <StatusBadge ok={transport.portOpen} label={transport.portOpen ? 'Ready for direct send' : 'Connect a USB serial port to enable'} />
          <StatusBadge ok={transport.connected} label={transport.connected ? 'Switch receiving commands' : 'Commands may queue before link'} />
        </div>
      </CardHeader>
      <CardContent className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(340px,1fr)]">
        <Card className="bg-background/70">
          <CardHeader>
            <CardTitle className="text-base">Buttons</CardTitle>
            <CardDescription>Tap any controller input once.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
            {INPUTS.map((input) => (
              <Button key={input} variant="outline" disabled={disabled} onClick={() => void tapInput(input)}>
                {input}
              </Button>
            ))}
          </CardContent>
        </Card>
        <Card className="bg-background/70">
          <CardHeader>
            <CardTitle className="text-base">Sticks</CardTitle>
            <CardDescription>Quick directional flicks for each stick.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {(['left', 'right'] as const).map((stick) => (
              <div key={stick} className="grid gap-2 rounded-xl border bg-background/80 p-3">
                <Badge variant="outline" className="w-fit">
                  {stick} stick
                </Badge>
                <div className="grid grid-cols-3 gap-2">
                  <div />
                  <Button size="sm" variant="outline" disabled={disabled} onClick={() => void flickStick(stick, 0, 1)}>
                    Up
                  </Button>
                  <div />
                  <Button size="sm" variant="outline" disabled={disabled} onClick={() => void flickStick(stick, -1, 0)}>
                    Left
                  </Button>
                  <Button size="sm" variant="outline" disabled={disabled} onClick={() => void flickStick(stick, 0, 0)}>
                    Center
                  </Button>
                  <Button size="sm" variant="outline" disabled={disabled} onClick={() => void flickStick(stick, 1, 0)}>
                    Right
                  </Button>
                  <div />
                  <Button size="sm" variant="outline" disabled={disabled} onClick={() => void flickStick(stick, 0, -1)}>
                    Down
                  </Button>
                  <div />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </CardContent>
    </Card>
  )
}

function TopBar(props: {
  snapshot: AppSnapshot
  selectedPortPath: string
  onSelectPort: (value: string) => void
  onRefreshPorts: () => Promise<void>
}): React.JSX.Element {
  const { snapshot, selectedPortPath, onRefreshPorts, onSelectPort } = props

  return (
    <Card className="border-white/60 bg-card/90 shadow-xl shadow-sky-950/5 backdrop-blur">
      <CardHeader className="gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.3em] text-primary uppercase">
            <Cpu className="size-3.5" />
            Switch2 Desktop
          </div>
          <CardTitle className="text-2xl font-semibold tracking-tight text-balance">
            Craft deterministic Joy-Con macros and trigger them over USB.
          </CardTitle>
          <CardDescription className="max-w-3xl text-[0.95rem]">
            Single-source macro library, explicit controller events, and a background runner ready for Raycast and URL commands.
          </CardDescription>
        </div>
        <div className="grid gap-2 sm:grid-cols-[220px_repeat(3,max-content)]">
          <Select value={selectedPortPath || undefined} onValueChange={onSelectPort}>
            <SelectTrigger>
              <SelectValue placeholder="Select USB serial port" />
            </SelectTrigger>
            <SelectContent>
              {snapshot.ports.map((port) => (
                <SelectItem key={port.path} value={port.path}>
                  {port.path}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={() => void onRefreshPorts()}>
            <RotateCcw className="size-4" />
            Refresh
          </Button>
          <Button disabled={!selectedPortPath} onClick={() => void window.switch2.connectPort(selectedPortPath)}>
            Connect
          </Button>
          <Button variant="secondary" disabled={!snapshot.transport.portOpen} onClick={() => void window.switch2.disconnectPort()}>
            Disconnect
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        <StatusBadge ok={snapshot.transport.portOpen} label={snapshot.transport.portOpen ? `USB ${snapshot.transport.portPath}` : 'USB offline'} />
        <StatusBadge ok={snapshot.transport.connected} label={snapshot.transport.connected ? 'Switch linked' : 'Switch idle'} />
        <StatusBadge ok={snapshot.transport.paired} label={snapshot.transport.paired ? 'Paired' : 'Awaiting grip/order'} />
      </CardContent>
    </Card>
  )
}

function MacroLibrary(props: {
  macros: MacroDocument[]
  selectedMacroId?: string
  onSelectMacro: (macro: MacroDocument) => void
}): React.JSX.Element {
  const { macros, selectedMacroId, onSelectMacro } = props

  return (
    <Card className="min-h-[620px] bg-sidebar/85 backdrop-blur">
      <CardHeader>
        <CardTitle>Macro Library</CardTitle>
        <CardDescription>Stored in local app support and addressable by URL command.</CardDescription>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void window.switch2.createMacro()}>
            <Plus className="size-4" />
            New
          </Button>
          <Button size="sm" variant="outline" disabled={!selectedMacroId} onClick={() => selectedMacroId && void window.switch2.duplicateMacro(selectedMacroId)}>
            Copy
          </Button>
          <Button size="sm" variant="outline" onClick={() => void window.switch2.importMacro()}>
            <Upload className="size-4" />
            Import
          </Button>
          <Button size="sm" variant="outline" disabled={!selectedMacroId} onClick={() => selectedMacroId && void window.switch2.exportMacro(selectedMacroId)}>
            <Download className="size-4" />
            Export
          </Button>
          <Button size="sm" variant="destructive" disabled={!selectedMacroId} onClick={() => selectedMacroId && void window.switch2.deleteMacro(selectedMacroId)}>
            <Trash2 className="size-4" />
            Delete
          </Button>
        </div>
      </CardHeader>
      <CardContent className="min-h-0 flex-1">
        <ScrollArea className="h-[490px] pr-4">
          <div className="space-y-3">
            {macros.map((macro) => (
              <button
                key={macro.id}
                type="button"
                onClick={() => onSelectMacro(macro)}
                className={cn(
                  'flex w-full flex-col gap-2 rounded-xl border p-4 text-left transition hover:border-primary/50 hover:bg-accent/40',
                  selectedMacroId === macro.id ? 'border-primary bg-primary/8 shadow-sm' : 'border-border/70 bg-background/80'
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-medium">{macro.name}</div>
                    <div className="text-xs text-muted-foreground">{macro.id}</div>
                  </div>
                  <Badge variant={macro.playbackMode === 'loop' ? 'default' : 'secondary'}>{macro.playbackMode}</Badge>
                </div>
                <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                  <span>{macro.steps.length} steps</span>
                  {macro.tags.map((tag) => (
                    <Badge key={tag} variant="outline">
                      {tag}
                    </Badge>
                  ))}
                </div>
              </button>
            ))}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}

function MacroEditor(props: {
  selectedMacro?: MacroDocument
  selectedStep?: MacroStep
  runnerStatus: AppSnapshot['runner']['status']
  onSelectStep: (stepId: string) => void
  onAddStep: (type: MacroStep['type']) => Promise<void>
  onRemoveStep: () => Promise<void>
}): React.JSX.Element {
  const { selectedMacro, selectedStep, runnerStatus, onSelectStep, onAddStep, onRemoveStep } = props

  return (
    <Card className="min-h-[620px] bg-card/92 shadow-xl shadow-sky-950/5 backdrop-blur">
      <CardHeader className="gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle>{selectedMacro?.name ?? 'No macro selected'}</CardTitle>
            <CardDescription>
              {selectedMacro ? `${selectedMacro.steps.length} explicit controller events` : 'Create or import a macro to start authoring.'}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!selectedMacro} onClick={() => selectedMacro && void window.switch2.runMacro(selectedMacro.id)}>
              <Play className="size-4" />
              Run
            </Button>
            <Button variant="outline" disabled={!selectedMacro} onClick={() => selectedMacro && void window.switch2.toggleMacro(selectedMacro.id)}>
              <Rows3 className="size-4" />
              Toggle
            </Button>
            <Button variant="secondary" onClick={() => void window.switch2.stopMacro()}>
              <Square className="size-4" />
              Stop
            </Button>
            <Button variant="outline" disabled={!selectedMacro || !selectedStep} onClick={() => selectedMacro && selectedStep && void window.switch2.stepMacro(selectedMacro.id, selectedStep.id)}>
              <StepForward className="size-4" />
              Step
            </Button>
            <Badge variant={runnerStatus === 'running' ? 'default' : runnerStatus === 'stopping' ? 'destructive' : 'secondary'}>
              {runnerStatus}
            </Badge>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['press', 'release', 'wait', 'stick'] as const).map((type) => (
            <Button key={type} size="sm" variant="outline" onClick={() => void onAddStep(type)}>
              <Plus className="size-4" />
              {type}
            </Button>
          ))}
          <Button size="sm" variant="destructive" disabled={!selectedStep} onClick={() => void onRemoveStep()}>
            <Trash2 className="size-4" />
            Remove
          </Button>
        </div>
      </CardHeader>
      <CardContent className="min-h-0 flex-1">
        <Tabs defaultValue="timeline" className="h-full">
          <TabsList className="w-full justify-start">
            <TabsTrigger value="timeline">Timeline</TabsTrigger>
            <TabsTrigger value="events">Event List</TabsTrigger>
          </TabsList>
          <TabsContent value="timeline" className="mt-4">
            <ScrollArea className="w-full whitespace-nowrap pb-4">
              <div className="flex min-h-42 gap-3 pr-4">
                {selectedMacro?.steps.map((step, index) => (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => onSelectStep(step.id)}
                    style={{ width: `${Math.max(108, stepDuration(step) * 0.55)}px` }}
                    className={cn(
                      'flex min-h-36 shrink-0 flex-col justify-between rounded-2xl border p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md',
                      stepTone(step),
                      selectedStep?.id === step.id && 'ring-2 ring-primary'
                    )}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <Badge variant="outline">#{index + 1}</Badge>
                      <span className="text-xs text-muted-foreground">{Math.round(stepDuration(step))} ms</span>
                    </div>
                    <div className="space-y-1">
                      <div className="font-medium capitalize">{step.type}</div>
                      <div className="text-sm text-muted-foreground">{describeStep(step)}</div>
                    </div>
                  </button>
                ))}
              </div>
            </ScrollArea>
          </TabsContent>
          <TabsContent value="events" className="mt-4">
            <ScrollArea className="h-[420px] pr-4">
              <div className="space-y-3">
                {selectedMacro?.steps.map((step, index) => (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => onSelectStep(step.id)}
                    className={cn(
                      'grid w-full grid-cols-[48px_96px_minmax(0,1fr)] items-center gap-3 rounded-xl border bg-background/80 p-3 text-left transition hover:border-primary/50 hover:bg-accent/40',
                      selectedStep?.id === step.id && 'border-primary bg-primary/8 shadow-sm'
                    )}
                  >
                    <Badge variant="outline" className="justify-center">
                      {index + 1}
                    </Badge>
                    <span className="font-medium capitalize">{step.type}</span>
                    <code className="truncate text-sm text-muted-foreground">{describeStep(step)}</code>
                  </button>
                ))}
              </div>
            </ScrollArea>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  )
}

function StatusBadge(props: { ok: boolean; label: string }): React.JSX.Element {
  return <Badge variant={props.ok ? 'default' : 'outline'}>{props.label}</Badge>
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
      return `${step.stick} (${step.x.toFixed(1)}, ${step.y.toFixed(1)})`
  }
}

function stepTone(step: MacroStep): string {
  switch (step.type) {
    case 'press':
      return 'border-amber-300/70 bg-amber-100/70'
    case 'release':
      return 'border-rose-300/70 bg-rose-100/70'
    case 'wait':
      return 'border-slate-300/70 bg-slate-100/80'
    case 'stick':
      return 'border-sky-300/70 bg-sky-100/75'
  }
}
