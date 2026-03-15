import { type CSSProperties, useState } from 'react'
import {
  Copy,
  Download,
  Expand,
  Files,
  Gamepad2,
  Grid2x2,
  List,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Square as StopSquareIcon,
  StepForward,
  Trash2,
  Upload,
  X
} from 'lucide-react'

import {
  type AppSnapshot,
  canRepeatStep,
  type ControllerStick,
  type MacroDocument,
  type MacroStep,
  type WindowPlatform,
  INPUTS,
  createId,
  formatInputChord,
  stepDuration
} from '@shared/contracts'
import { InspectorPanel, RunLog } from '@/components/macro-sidepanels'
import { MacroBoyLogo } from '@/components/macroboy-logo'
import { usePaneLayout } from '@/hooks/use-pane-layout'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from '@/components/ui/empty'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

interface MacroWorkbenchProps {
  snapshot: AppSnapshot
  platform: WindowPlatform | null
  nameFocusToken: number
  selectedMacro?: MacroDocument
  selectedStep?: MacroStep
  selectedPortPath: string
  onCreateMacro: () => Promise<void>
  onSelectMacro: (macro: MacroDocument) => void
  onSelectStep: (stepId: string) => void
  onSelectPort: (value: string) => void
  onRefreshPorts: () => Promise<void>
  onUpdateMacro: (transform: (macro: MacroDocument) => MacroDocument) => Promise<void>
  onUpdateStep: (transform: (step: MacroStep) => MacroStep) => Promise<void>
  onAddStep: (type: MacroStep['type']) => Promise<void>
  onCopyStep: (stepId: string, targetIndex: number) => Promise<void>
  onDuplicateStep: (stepId: string) => Promise<void>
  onMoveStep: (stepId: string, targetStepId: string, position: DropPosition) => Promise<void>
  onDeleteStep: (stepId: string) => Promise<void>
  onRemoveStep: () => Promise<void>
}

type SidebarView = 'explorer' | 'controls'
type DropPosition = 'before' | 'after'
const PORT_PLACEHOLDER_VALUE = '__no_port__'

export function MacroWorkbench(props: MacroWorkbenchProps): React.JSX.Element {
  const {
    snapshot,
    platform,
    nameFocusToken,
    selectedMacro,
    selectedStep,
    selectedPortPath,
    onCreateMacro,
    onSelectMacro,
    onSelectStep,
    onSelectPort,
    onRefreshPorts,
    onUpdateMacro,
    onUpdateStep,
    onAddStep,
    onCopyStep,
    onDuplicateStep,
    onMoveStep,
    onDeleteStep,
    onRemoveStep
  } = props
  const [sidebarView, setSidebarView] = useState<SidebarView>('explorer')
  const [logsCollapsed, setLogsCollapsed] = useState(false)
  const { sizes, startResize } = usePaneLayout()

  const layoutStyle = {
    '--left-pane': `${sizes.left}px`,
    '--right-pane': `${sizes.right}px`,
    '--bottom-pane': `${logsCollapsed ? 48 : sizes.bottom}px`
  } as CSSProperties
  const selectedRunnerStatus =
    selectedMacro && snapshot.runner.macroId === selectedMacro.id ? snapshot.runner.status : 'idle'
  const activeStepId =
    selectedMacro && snapshot.runner.macroId === selectedMacro.id
      ? selectedMacro.steps[snapshot.runner.stepIndex ?? -1]?.id
      : undefined

  return (
    <div className="h-screen overflow-hidden bg-background">
      <div
        className="grid h-full grid-cols-[var(--left-pane)_4px_minmax(0,1fr)_4px_var(--right-pane)] grid-rows-[42px_minmax(0,1fr)_4px_var(--bottom-pane)]"
        style={layoutStyle}
      >
        <WorkspaceBar
          platform={platform}
          snapshot={snapshot}
          selectedPortPath={selectedPortPath}
          onRefreshPorts={onRefreshPorts}
          onSelectPort={onSelectPort}
        />
        <SidebarPane
          snapshot={snapshot}
          selectedView={sidebarView}
          selectedMacro={selectedMacro}
          onCreateMacro={onCreateMacro}
          onSelectView={setSidebarView}
          onSelectMacro={onSelectMacro}
        />
        <ResizeHandle
          orientation="vertical"
          className="col-start-2 row-start-2"
          onMouseDown={(event) => startResize('left', event)}
        />
        <div className="col-start-3 row-start-2 min-h-0 border-r border-border">
          <MacroEditor
            macros={snapshot.macros}
            selectedMacro={selectedMacro}
            selectedStep={selectedStep}
            runnerStatus={selectedRunnerStatus}
            activeStepId={activeStepId}
            onSelectMacro={onSelectMacro}
            onSelectStep={onSelectStep}
            onAddStep={onAddStep}
            onCopyStep={onCopyStep}
            onDuplicateStep={onDuplicateStep}
            onMoveStep={onMoveStep}
            onDeleteStep={onDeleteStep}
            onRemoveStep={onRemoveStep}
          />
        </div>
        <ResizeHandle
          orientation="vertical"
          className="col-start-4 row-start-2"
          onMouseDown={(event) => startResize('right', event)}
        />
        <div className="col-start-5 row-start-2 min-h-0">
          <InspectorPanel
            macros={snapshot.macros}
            nameFocusToken={nameFocusToken}
            selectedMacro={selectedMacro}
            selectedStep={selectedStep}
            onUpdateMacro={onUpdateMacro}
            onUpdateStep={onUpdateStep}
          />
        </div>
        {!logsCollapsed ? (
          <ResizeHandle
            orientation="horizontal"
            className="col-start-1 col-end-[-1] row-start-3"
            onMouseDown={(event) => startResize('bottom', event)}
          />
        ) : null}
        <div className="col-start-1 col-end-[-1] row-start-4 min-h-0 border-t border-border">
          <RunLog
            logs={snapshot.logs}
            logsEnabled={snapshot.settings.logsEnabled}
            collapsed={logsCollapsed}
            onToggleCollapse={() => setLogsCollapsed((value) => !value)}
          />
        </div>
      </div>
    </div>
  )
}

function WorkspaceBar(props: {
  platform: WindowPlatform | null
  snapshot: AppSnapshot
  selectedPortPath: string
  onRefreshPorts: () => Promise<void>
  onSelectPort: (value: string) => void
}): React.JSX.Element {
  const { platform, snapshot, selectedPortPath, onRefreshPorts, onSelectPort } = props
  const isMac = platform === 'darwin'

  return (
    <header
      className={cn(
        'col-span-full flex h-12 items-center justify-between gap-3 border-b border-border bg-sidebar/70 pr-3 [-webkit-app-region:drag]',
        isMac ? 'pl-20' : 'pl-3'
      )}
    >
      <div className="ml-6">
        <MacroBoyLogo />
      </div>
      <div className="flex h-full items-center gap-2 self-stretch [-webkit-app-region:no-drag]">
        {!isMac ? <WindowControls /> : null}
        <div className="flex items-center gap-2">
          <Select
            value={selectedPortPath || PORT_PLACEHOLDER_VALUE}
            onValueChange={(value) => {
              if (value !== PORT_PLACEHOLDER_VALUE) {
                onSelectPort(value)
              }
            }}
          >
            <SelectTrigger size="sm" className="min-w-56 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={cn('size-2 rounded-full', transportDotTone(snapshot.transport))}
                  title={transportLabel(snapshot.transport)}
                />
                <SelectValue placeholder="Select USB serial port" />
              </div>
            </SelectTrigger>
            <SelectContent position="popper" className="w-(--radix-select-trigger-width)">
              <SelectGroup>
                <SelectItem value={PORT_PLACEHOLDER_VALUE} disabled>
                  Select USB serial port
                </SelectItem>
                {snapshot.ports.map((port) => (
                  <SelectItem key={port.path} value={port.path}>
                    {port.path}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={() => void onRefreshPorts()}>
            <RotateCcw data-icon="inline-start" />
            Refresh
          </Button>
          <Button
            size="sm"
            disabled={!selectedPortPath}
            onClick={() => void window.switch2.connectPort(selectedPortPath)}
          >
            Connect
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!snapshot.transport.portOpen}
            onClick={() => void window.switch2.disconnectPort()}
          >
            Disconnect
          </Button>
        </div>
      </div>
    </header>
  )
}

function WindowControls(): React.JSX.Element {
  return (
    <div className="flex items-center gap-1 self-center">
      <Button
        size="icon-sm"
        variant="ghost"
        title="Minimize window"
        aria-label="Minimize window"
        onClick={() => void window.switch2.windowControl('minimize')}
      >
        <Minus />
      </Button>
      <Button
        size="icon-sm"
        variant="ghost"
        title="Maximize window"
        aria-label="Maximize window"
        onClick={() => void window.switch2.windowControl('toggleMaximize')}
      >
        <Expand />
      </Button>
      <Button
        size="icon-sm"
        variant="ghost"
        title="Close window"
        aria-label="Close window"
        onClick={() => void window.switch2.windowControl('close')}
      >
        <X />
      </Button>
    </div>
  )
}

function ResizeHandle(props: {
  orientation: 'horizontal' | 'vertical'
  className?: string
  onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => void
}): React.JSX.Element {
  const isVertical = props.orientation === 'vertical'

  return (
    <div
      role="separator"
      aria-orientation={props.orientation}
      className={cn(
        'relative bg-border/60 transition-colors hover:bg-primary/50',
        isVertical ? 'w-full cursor-col-resize' : 'h-full cursor-row-resize',
        props.className
      )}
      onMouseDown={props.onMouseDown}
    >
      <div
        className={cn(
          'absolute rounded-full bg-border',
          isVertical
            ? 'top-1/2 left-1/2 h-10 w-px -translate-x-1/2 -translate-y-1/2'
            : 'top-1/2 left-1/2 h-px w-10 -translate-x-1/2 -translate-y-1/2'
        )}
      />
    </div>
  )
}

function RailButton(props: {
  active: boolean
  label: string
  children: React.ReactNode
  onClick: () => void
}): React.JSX.Element {
  return (
    <Button
      size="icon-sm"
      variant={props.active ? 'secondary' : 'ghost'}
      title={props.label}
      aria-label={props.label}
      onClick={props.onClick}
    >
      {props.children}
    </Button>
  )
}

function SidebarPane(props: {
  snapshot: AppSnapshot
  selectedView: SidebarView
  selectedMacro?: MacroDocument
  onCreateMacro: () => Promise<void>
  onSelectView: (value: SidebarView) => void
  onSelectMacro: (macro: MacroDocument) => void
}): React.JSX.Element {
  const { snapshot, selectedView, selectedMacro, onCreateMacro, onSelectView, onSelectMacro } =
    props

  return (
    <div className="min-h-0 border-r border-border bg-sidebar/20">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
        <RailButton
          active={selectedView === 'explorer'}
          label="Explorer"
          onClick={() => onSelectView('explorer')}
        >
          <Files />
        </RailButton>
        <RailButton
          active={selectedView === 'controls'}
          label="Controls"
          onClick={() => onSelectView('controls')}
        >
          <Gamepad2 />
        </RailButton>
      </div>
      <div className="min-h-0">
        {selectedView === 'explorer' ? (
          <MacroLibrary
            macros={snapshot.macros}
            runner={snapshot.runner}
            selectedMacroId={selectedMacro?.id}
            onCreateMacro={onCreateMacro}
            onSelectMacro={onSelectMacro}
          />
        ) : (
          <ScrollArea className="h-full">
            <DirectControls transport={snapshot.transport} />
          </ScrollArea>
        )}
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
    await sendStep({
      id: createId('manual'),
      type: 'tap',
      input,
      behavior: 'always',
      disabled: false
    })
  }

  async function flickStick(stick: ControllerStick, x: number, y: number): Promise<void> {
    await sendStep({ id: createId('manual'), type: 'stick', stick, x, y, disabled: false })
    await sendStep({ id: createId('manual'), type: 'wait', durationMs: 60, disabled: false })
    await sendStep({ id: createId('manual'), type: 'stick', stick, x: 0, y: 0, disabled: false })
  }

  return (
    <Card className="h-full min-h-0 gap-0 rounded-none border-0 bg-transparent py-0 shadow-none ring-0">
      <CardHeader className="gap-2 border-b border-border py-3">
        <h2>Direct Controls</h2>
        <CardDescription>Tap buttons or flick sticks without building a macro.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 py-4">
        <div className="flex flex-wrap gap-2">
          <StatusBadge
            ok={transport.portOpen}
            label={transport.portOpen ? 'Ready' : 'Port required'}
          />
          <StatusBadge
            ok={transport.connected}
            label={transport.connected ? 'Live link' : 'Buffered'}
          />
        </div>
        <section className="flex flex-col gap-3">
          <h3>Buttons</h3>
          <div className="grid grid-cols-3 gap-2">
            {INPUTS.map((input) => (
              <Button
                key={input}
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => void tapInput(input)}
              >
                {input}
              </Button>
            ))}
          </div>
        </section>
        <section className="flex flex-col gap-3">
          <h3>Sticks</h3>
          <div className="grid gap-3">
            {(['left', 'right'] as const).map((stick) => (
              <div
                key={stick}
                className="grid gap-2 rounded-lg border border-border bg-background/80 p-3"
              >
                <Badge variant="outline" className="w-fit">
                  {stick} stick
                </Badge>
                <div className="grid grid-cols-3 gap-2">
                  <div />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => void flickStick(stick, 0, 1)}
                  >
                    Up
                  </Button>
                  <div />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => void flickStick(stick, -1, 0)}
                  >
                    Left
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => void flickStick(stick, 0, 0)}
                  >
                    Center
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => void flickStick(stick, 1, 0)}
                  >
                    Right
                  </Button>
                  <div />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => void flickStick(stick, 0, -1)}
                  >
                    Down
                  </Button>
                  <div />
                </div>
              </div>
            ))}
          </div>
        </section>
      </CardContent>
    </Card>
  )
}

function MacroLibrary(props: {
  macros: MacroDocument[]
  runner: AppSnapshot['runner']
  selectedMacroId?: string
  onCreateMacro: () => Promise<void>
  onSelectMacro: (macro: MacroDocument) => void
}): React.JSX.Element {
  const { macros, runner, selectedMacroId, onCreateMacro, onSelectMacro } = props

  return (
    <Card className="h-full min-h-0 gap-0 rounded-none border-0 bg-transparent py-0 shadow-none ring-0">
      <CardHeader className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border py-2.5">
        <h2>Macros</h2>
        <div className="flex items-center justify-self-end gap-1">
          <Button
            size="icon-sm"
            title="New macro"
            aria-label="New macro"
            onClick={() => void onCreateMacro()}
          >
            <Plus />
          </Button>
          <Button
            size="icon-sm"
            variant="outline"
            title="Import macro"
            aria-label="Import macro"
            onClick={() => void window.switch2.importMacro()}
          >
            <Upload />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="min-h-0 flex-1 px-0 py-0">
        <ScrollArea className="h-full">
          <div className="flex flex-col gap-0.5">
            {macros.map((macro) => {
              const isActive = runner.macroId === macro.id && runner.status !== 'idle'

              return (
                <ContextMenu key={macro.id}>
                  <ContextMenuTrigger asChild>
                    <div
                      className={cn(
                        'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-2 py-0.5',
                        selectedMacroId === macro.id
                          ? 'bg-muted text-foreground'
                          : 'text-foreground'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectMacro(macro)}
                        className="min-w-0 px-1 py-1 text-left text-sm transition hover:bg-muted/60"
                      >
                        <div className="truncate font-medium">{macro.name}</div>
                      </button>
                      <div className="flex items-center gap-1">
                        <Badge
                          variant="outline"
                          className={cn(
                            'min-w-7 justify-center px-1.5',
                            selectedMacroId === macro.id && 'bg-background/80'
                          )}
                        >
                          {macro.steps.length}
                        </Badge>
                        <Button
                          size="icon-sm"
                          variant={isActive ? 'secondary' : 'ghost'}
                          title={isActive ? 'Stop macro' : 'Run macro'}
                          aria-label={isActive ? 'Stop macro' : 'Run macro'}
                          onClick={() =>
                            void (isActive
                              ? window.switch2.stopMacro()
                              : window.switch2.runMacro(macro.id))
                          }
                        >
                          {isActive ? (
                            <StopSquareIcon className="size-3.5" />
                          ) : (
                            <Play className="size-3.5" />
                          )}
                        </Button>
                      </div>
                    </div>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuItem onClick={() => void window.switch2.duplicateMacro(macro.id)}>
                      <Copy />
                      Duplicate
                    </ContextMenuItem>
                    <ContextMenuItem onClick={() => void window.switch2.exportMacro(macro.id)}>
                      <Download />
                      Export
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      variant="destructive"
                      onClick={() => void window.switch2.deleteMacro(macro.id)}
                    >
                      <Trash2 />
                      Delete
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              )
            })}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}

function MacroEditor(props: {
  macros: MacroDocument[]
  selectedMacro?: MacroDocument
  selectedStep?: MacroStep
  runnerStatus: AppSnapshot['runner']['status']
  activeStepId?: string
  onSelectMacro: (macro: MacroDocument) => void
  onSelectStep: (stepId: string) => void
  onAddStep: (type: MacroStep['type']) => Promise<void>
  onCopyStep: (stepId: string, targetIndex: number) => Promise<void>
  onDuplicateStep: (stepId: string) => Promise<void>
  onMoveStep: (stepId: string, targetStepId: string, position: DropPosition) => Promise<void>
  onDeleteStep: (stepId: string) => Promise<void>
  onRemoveStep: () => Promise<void>
}): React.JSX.Element {
  const {
    macros,
    selectedMacro,
    selectedStep,
    runnerStatus,
    activeStepId,
    onSelectMacro,
    onSelectStep,
    onAddStep,
    onCopyStep,
    onDuplicateStep,
    onMoveStep,
    onDeleteStep,
    onRemoveStep
  } = props
  const [draggedStepId, setDraggedStepId] = useState<string>()
  const [draggedStepMode, setDraggedStepMode] = useState<'move' | 'copy'>('move')
  const [dropIndex, setDropIndex] = useState<number>()
  const steps = selectedMacro?.steps ?? []

  async function handleDrop(targetIndex: number): Promise<void> {
    const draggedIndex = steps.findIndex((step) => step.id === draggedStepId)
    if (!draggedStepId || draggedIndex < 0 || steps.length === 0) {
      setDraggedStepId(undefined)
      setDropIndex(undefined)
      return
    }

    if (draggedStepMode === 'copy') {
      await onCopyStep(draggedStepId, targetIndex)
      setDraggedStepId(undefined)
      setDraggedStepMode('move')
      setDropIndex(undefined)
      return
    }

    const insertionIndex = normalizeDropIndex(targetIndex, draggedIndex)
    if (insertionIndex === draggedIndex) {
      setDraggedStepId(undefined)
      setDraggedStepMode('move')
      setDropIndex(undefined)
      return
    }

    if (targetIndex >= steps.length) {
      await onMoveStep(draggedStepId, steps[steps.length - 1]!.id, 'after')
    } else {
      await onMoveStep(draggedStepId, steps[targetIndex]!.id, 'before')
    }

    setDraggedStepId(undefined)
    setDraggedStepMode('move')
    setDropIndex(undefined)
  }

  function updateDropIndex(nextIndex: number): void {
    if (!draggedStepId) {
      return
    }
    setDropIndex(nextIndex)
  }

  function openCalledMacro(step: MacroStep): void {
    if (step.type !== 'call') {
      return
    }
    const macro = macros.find((entry) => entry.id === step.macroId)
    if (!macro) {
      return
    }
    onSelectMacro(macro)
  }

  return (
    <Card className="h-full min-h-0 gap-0 rounded-none border-0 bg-transparent py-0 shadow-none ring-0">
      <Tabs defaultValue="timeline" className="h-full">
        <CardHeader className="gap-3 border-b border-border py-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1>{selectedMacro?.name ?? 'No macro selected'}</h1>
                <Badge
                  variant={
                    runnerStatus === 'running'
                      ? 'default'
                      : runnerStatus === 'stopping'
                        ? 'destructive'
                        : 'secondary'
                  }
                >
                  {runnerStatus}
                </Badge>
              </div>
              <CardDescription>
                {selectedMacro
                  ? `${selectedMacro.steps.length} ${selectedMacro.steps.length === 1 ? 'step' : 'steps'}`
                  : 'Create or import a macro to start editing.'}
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={runnerStatus === 'idle' ? 'default' : 'secondary'}
                disabled={!selectedMacro && runnerStatus === 'idle'}
                onClick={() =>
                  runnerStatus === 'idle'
                    ? selectedMacro && void window.switch2.runMacro(selectedMacro.id)
                    : void window.switch2.stopMacro()
                }
              >
                {runnerStatus === 'idle' ? (
                  <Play data-icon="inline-start" />
                ) : (
                  <StopSquareIcon data-icon="inline-start" />
                )}
                {runnerStatus === 'idle'
                  ? 'Run'
                  : runnerStatus === 'stopping'
                    ? 'Stopping'
                    : 'Stop'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!selectedMacro || !selectedStep}
                onClick={() =>
                  selectedMacro &&
                  selectedStep &&
                  void window.switch2.stepMacro(selectedMacro.id, selectedStep.id)
                }
              >
                <StepForward data-icon="inline-start" />
                Step
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-2">
              {(['tap', 'press', 'release', 'wait', 'stick', 'call', 'jump'] as const).map(
                (type) => (
                  <Button
                    key={type}
                    size="sm"
                    variant="outline"
                    onClick={() => void onAddStep(type)}
                  >
                    <Plus data-icon="inline-start" />
                    {formatStepTypeLabel(type)}
                  </Button>
                )
              )}
              <Button
                size="sm"
                variant="destructive"
                disabled={!selectedStep}
                onClick={() => void onRemoveStep()}
              >
                <Trash2 data-icon="inline-start" />
                Remove
              </Button>
            </div>
            <TabsList className="ml-auto">
              <TabsTrigger value="timeline" title="Grid view" aria-label="Grid view">
                <Grid2x2 className="size-3.5" />
              </TabsTrigger>
              <TabsTrigger value="events" title="List view" aria-label="List view">
                <List className="size-3.5" />
              </TabsTrigger>
            </TabsList>
          </div>
        </CardHeader>
        <CardContent className="min-h-0 flex-1 px-0 py-0">
          {selectedMacro && steps.length === 0 ? (
            <div className="flex h-full items-center justify-center px-4 py-4">
              <MacroEditorEmptyState onAddStep={onAddStep} />
            </div>
          ) : (
            <>
              <TabsContent value="timeline" className="mt-4 flex-none px-3 pb-3">
                <div className="px-1 py-1">
                  <div className="flex flex-wrap items-stretch gap-3">
                    {steps.map((step, index) => (
                      <TimelineStepCard
                        key={step.id}
                        activeStepId={activeStepId}
                        draggedStepId={draggedStepId}
                        draggedStepMode={draggedStepMode}
                        dropIndex={dropIndex}
                        index={index}
                        macros={macros}
                        selectedStep={selectedStep}
                        step={step}
                        steps={steps}
                        onHandleDrop={handleDrop}
                        onOpenCalledMacro={openCalledMacro}
                        onSelectStep={onSelectStep}
                        onDuplicateStep={onDuplicateStep}
                        onDeleteStep={onDeleteStep}
                        onSetDraggedStepId={setDraggedStepId}
                        onSetDraggedStepMode={setDraggedStepMode}
                        onSetDropIndex={setDropIndex}
                        onUpdateDropIndex={updateDropIndex}
                      />
                    ))}
                  </div>
                </div>
              </TabsContent>
              <TabsContent value="events" className="mt-4 min-h-0 px-0 pb-3">
                <ScrollArea className="h-full">
                  <div>
                    {steps.map((step, index) => (
                      <div
                        key={step.id}
                        className="relative"
                        onDragOver={(event) => {
                          event.preventDefault()
                          event.dataTransfer.dropEffect = draggedStepMode
                          const bounds = event.currentTarget.getBoundingClientRect()
                          updateDropIndex(
                            event.clientY < bounds.top + bounds.height / 2 ? index : index + 1
                          )
                        }}
                        onDrop={(event) => {
                          event.preventDefault()
                          const bounds = event.currentTarget.getBoundingClientRect()
                          void handleDrop(
                            event.clientY < bounds.top + bounds.height / 2 ? index : index + 1
                          )
                        }}
                      >
                        {isDropSeparatorVisible(dropIndex, draggedStepId, steps, index) ? (
                          <div
                            className="absolute inset-x-3 top-0 h-0.5 -translate-y-1/2 rounded-full bg-primary"
                            onDragOver={(event) => {
                              event.preventDefault()
                              event.dataTransfer.dropEffect = draggedStepMode
                              updateDropIndex(index)
                            }}
                            onDrop={(event) => {
                              event.preventDefault()
                              void handleDrop(index)
                            }}
                          />
                        ) : null}
                        <StepContextMenu
                          step={step}
                          onDuplicateStep={onDuplicateStep}
                          onDeleteStep={onDeleteStep}
                        >
                          <button
                            type="button"
                            draggable
                            onClick={() => onSelectStep(step.id)}
                            onDoubleClick={() => openCalledMacro(step)}
                            onDragStart={(event) => {
                              const mode = event.altKey ? 'copy' : 'move'
                              event.dataTransfer.effectAllowed = mode
                              event.dataTransfer.setData('text/plain', step.id)
                              setDraggedStepId(step.id)
                              setDraggedStepMode(mode)
                            }}
                            onDragEnd={() => {
                              setDraggedStepId(undefined)
                              setDraggedStepMode('move')
                              setDropIndex(undefined)
                            }}
                            className={cn(
                              'grid w-full cursor-grab grid-cols-[72px_88px_minmax(0,1fr)_auto] items-center gap-3 border-b px-3 py-2.5 text-left transition hover:bg-accent/40 active:cursor-grabbing last:border-b-0',
                              activeStepId === step.id && 'bg-primary/8',
                              selectedStep?.id === step.id &&
                                'border-primary/20 bg-accent text-accent-foreground',
                              step.disabled && 'text-muted-foreground opacity-55',
                              draggedStepId === step.id && 'opacity-60'
                            )}
                          >
                            <div className="flex items-center gap-2">
                              <Badge
                                variant="outline"
                                className={cn(
                                  'min-w-9 justify-center',
                                  selectedStep?.id === step.id &&
                                    'border-primary/20 bg-accent text-accent-foreground'
                                )}
                              >
                                {index + 1}
                              </Badge>
                              {step.disabled ? <Badge variant="secondary">Off</Badge> : null}
                              {activeStepId === step.id ? <Badge>Live</Badge> : null}
                            </div>
                            <span className="font-medium">{formatStepTypeLabel(step.type)}</span>
                            <span className="truncate text-sm text-muted-foreground">
                              {describeStep(step, macros)}
                            </span>
                            {shouldShowStepDurationBadge(step) ? (
                              <Badge
                                variant="secondary"
                                className="justify-self-end px-2 text-[11px]"
                              >
                                {Math.round(stepDuration(step))} ms
                              </Badge>
                            ) : null}
                          </button>
                        </StepContextMenu>
                        {isDropSeparatorVisible(dropIndex, draggedStepId, steps, index + 1) ? (
                          <div
                            className="absolute inset-x-3 bottom-0 h-0.5 translate-y-1/2 rounded-full bg-primary"
                            onDragOver={(event) => {
                              event.preventDefault()
                              event.dataTransfer.dropEffect = draggedStepMode
                              updateDropIndex(index + 1)
                            }}
                            onDrop={(event) => {
                              event.preventDefault()
                              void handleDrop(index + 1)
                            }}
                          />
                        ) : null}
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </TabsContent>
            </>
          )}
        </CardContent>
      </Tabs>
    </Card>
  )
}

function MacroEditorEmptyState(props: {
  onAddStep: (type: MacroStep['type']) => Promise<void>
}): React.JSX.Element {
  return (
    <Empty className="mx-auto max-w-md border bg-muted/20">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <List />
        </EmptyMedia>
        <EmptyTitle>No steps yet</EmptyTitle>
        <EmptyDescription>
          Start this macro with a few explicit controller events, then refine timing in the
          inspector.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {(['tap', 'press', 'wait', 'call'] as const).map((type) => (
            <Button
              key={type}
              size="sm"
              variant={type === 'tap' ? 'default' : 'outline'}
              onClick={() => void props.onAddStep(type)}
            >
              <Plus data-icon="inline-start" />
              {formatStepTypeLabel(type)}
            </Button>
          ))}
        </div>
      </EmptyContent>
    </Empty>
  )
}

function StepContextMenu(props: {
  step: MacroStep
  children: React.ReactElement
  onDuplicateStep: (stepId: string) => Promise<void>
  onDeleteStep: (stepId: string) => Promise<void>
}): React.JSX.Element {
  const { step, children, onDuplicateStep, onDeleteStep } = props

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onClick={() => void onDuplicateStep(step.id)}>
          <Copy />
          Duplicate
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" onClick={() => void onDeleteStep(step.id)}>
          <Trash2 />
          Delete
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

function TimelineStepCard(props: {
  activeStepId?: string
  draggedStepId?: string
  draggedStepMode: 'move' | 'copy'
  dropIndex?: number
  index: number
  macros: MacroDocument[]
  selectedStep?: MacroStep
  step: MacroStep
  steps: MacroStep[]
  onHandleDrop: (targetIndex: number) => Promise<void>
  onOpenCalledMacro: (step: MacroStep) => void
  onSelectStep: (stepId: string) => void
  onDuplicateStep: (stepId: string) => Promise<void>
  onDeleteStep: (stepId: string) => Promise<void>
  onSetDraggedStepId: (stepId: string | undefined) => void
  onSetDraggedStepMode: (mode: 'move' | 'copy') => void
  onSetDropIndex: (dropIndex: number | undefined) => void
  onUpdateDropIndex: (nextIndex: number) => void
}): React.JSX.Element {
  const {
    activeStepId,
    draggedStepId,
    draggedStepMode,
    dropIndex,
    index,
    macros,
    selectedStep,
    step,
    steps,
    onHandleDrop,
    onOpenCalledMacro,
    onSelectStep,
    onDuplicateStep,
    onDeleteStep,
    onSetDraggedStepId,
    onSetDraggedStepMode,
    onSetDropIndex,
    onUpdateDropIndex
  } = props
  const detail = describeTimelineStep(step, macros)

  return (
    <div
      className="relative flex shrink-0 items-stretch"
      onDragOver={(event) => {
        event.preventDefault()
        event.dataTransfer.dropEffect = draggedStepMode
        const bounds = event.currentTarget.getBoundingClientRect()
        onUpdateDropIndex(event.clientX < bounds.left + bounds.width / 2 ? index : index + 1)
      }}
      onDrop={(event) => {
        event.preventDefault()
        const bounds = event.currentTarget.getBoundingClientRect()
        void onHandleDrop(event.clientX < bounds.left + bounds.width / 2 ? index : index + 1)
      }}
    >
      {isDropSeparatorVisible(dropIndex, draggedStepId, steps, index) ? (
        <div
          className="my-3 mr-1.5 w-1 shrink-0 self-stretch rounded-full bg-primary"
          onDragOver={(event) => {
            event.preventDefault()
            event.dataTransfer.dropEffect = draggedStepMode
            onUpdateDropIndex(index)
          }}
          onDrop={(event) => {
            event.preventDefault()
            void onHandleDrop(index)
          }}
        />
      ) : null}
      <StepContextMenu
        step={step}
        onDuplicateStep={onDuplicateStep}
        onDeleteStep={onDeleteStep}
      >
        <button
          type="button"
          draggable
          onClick={() => onSelectStep(step.id)}
          onDoubleClick={() => onOpenCalledMacro(step)}
          onDragStart={(event) => {
            const mode = event.altKey ? 'copy' : 'move'
            event.dataTransfer.effectAllowed = mode
            event.dataTransfer.setData('text/plain', step.id)
            onSetDraggedStepId(step.id)
            onSetDraggedStepMode(mode)
          }}
          onDragEnd={() => {
            onSetDraggedStepId(undefined)
            onSetDraggedStepMode('move')
            onSetDropIndex(undefined)
          }}
          className={cn(
            'flex min-h-28 w-44 shrink-0 cursor-grab flex-col justify-between rounded-xl border p-3 text-left transition hover:-translate-y-0.5 hover:shadow-md active:cursor-grabbing',
            stepTone(step),
            step.disabled && 'text-muted-foreground hover:translate-y-0 hover:shadow-none',
            activeStepId === step.id && 'border-primary bg-primary/12 shadow-md shadow-primary/15',
            selectedStep?.id === step.id && 'ring-2 ring-primary',
            draggedStepId === step.id && 'opacity-60'
          )}
        >
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Badge variant="outline">#{index + 1}</Badge>
              {step.disabled ? <Badge variant="secondary">Off</Badge> : null}
              {activeStepId === step.id ? <Badge>Live</Badge> : null}
            </div>
            {shouldShowStepDurationBadge(step) ? (
              <Badge variant="secondary" className="px-2 text-[11px]">
                {Math.round(stepDuration(step))} ms
              </Badge>
            ) : null}
          </div>
          <div className="flex flex-col gap-1">
            <div className="font-medium">{formatStepTypeLabel(step.type)}</div>
            {detail ? <div className="text-sm text-muted-foreground">{detail}</div> : null}
          </div>
        </button>
      </StepContextMenu>
      {isDropSeparatorVisible(dropIndex, draggedStepId, steps, index + 1) ? (
        <div
          className="my-3 ml-1.5 w-1 shrink-0 self-stretch rounded-full bg-primary"
          onDragOver={(event) => {
            event.preventDefault()
            onUpdateDropIndex(index + 1)
          }}
          onDrop={(event) => {
            event.preventDefault()
            void onHandleDrop(index + 1)
          }}
        />
      ) : null}
    </div>
  )
}

function StatusBadge(props: { ok: boolean; label: string }): React.JSX.Element {
  return <Badge variant={props.ok ? 'default' : 'outline'}>{props.label}</Badge>
}

function transportLabel(transport: AppSnapshot['transport']): string {
  if (!transport.portOpen) {
    return 'USB off'
  }
  if (!transport.connected) {
    return 'USB connected · waiting for Switch'
  }
  if (!transport.paired) {
    return 'Switch linked · not paired'
  }
  return 'Ready'
}

function transportDotTone(transport: AppSnapshot['transport']): string {
  if (!transport.portOpen) {
    return 'bg-muted-foreground/40'
  }
  if (!transport.connected || !transport.paired) {
    return 'bg-amber-500'
  }
  return 'bg-emerald-500'
}

function describeStep(step: MacroStep, macros: MacroDocument[]): string {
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
      return withRepeatSuffix(step, `${step.stick} (${step.x.toFixed(1)}, ${step.y.toFixed(1)})`)
    case 'call':
      return `run ${macros.find((macro) => macro.id === step.macroId)?.name ?? step.macroId}`
    case 'jump':
      return `go to ${macros.find((macro) => macro.id === step.macroId)?.name ?? step.macroId}`
  }
}

function withRepeatSuffix(step: MacroStep, label: string): string {
  return canRepeatStep(step) && step.repeatForMs && step.repeatForMs > 0
    ? `${label} for ${step.repeatForMs}ms`
    : label
}

function describeTimelineStep(step: MacroStep, macros: MacroDocument[]): string {
  switch (step.type) {
    case 'press':
      return formatInputChord(step.inputs)
    case 'release':
      return formatInputChord(step.inputs)
    case 'tap':
      return step.behavior === 'once' ? `${step.input} once` : step.input
    case 'wait':
      return ''
    case 'stick':
      return `${step.stick} (${step.x.toFixed(1)}, ${step.y.toFixed(1)})`
    case 'call':
      return macros.find((macro) => macro.id === step.macroId)?.name ?? step.macroId
    case 'jump':
      return macros.find((macro) => macro.id === step.macroId)?.name ?? step.macroId
  }
}

function shouldShowStepDurationBadge(step: MacroStep): boolean {
  return (
    stepDuration(step) > 0 && (step.type !== 'tap' || (canRepeatStep(step) && !!step.repeatForMs))
  )
}

function formatStepTypeLabel(type: MacroStep['type']): string {
  switch (type) {
    case 'call':
      return 'Call macro'
    case 'jump':
      return 'Go to macro'
    default:
      return type
  }
}

function stepTone(step: MacroStep): string {
  if (step.disabled) {
    return 'border-border/60 bg-muted/30'
  }

  switch (step.type) {
    case 'tap':
      return 'border-emerald-300/70 bg-emerald-100/75'
    case 'press':
      return 'border-amber-300/70 bg-amber-100/70'
    case 'release':
      return 'border-rose-300/70 bg-rose-100/70'
    case 'wait':
      return 'border-slate-300/70 bg-slate-100/80'
    case 'stick':
      return 'border-sky-300/70 bg-sky-100/75'
    case 'call':
      return 'border-violet-300/70 bg-violet-100/75'
    case 'jump':
      return 'border-teal-300/70 bg-teal-100/75'
  }
}

function isDropSeparatorVisible(
  dropIndex: number | undefined,
  draggedStepId: string | undefined,
  steps: MacroStep[],
  slotIndex: number
): boolean {
  if (dropIndex === undefined || !draggedStepId) {
    return false
  }

  const draggedIndex = steps.findIndex((step) => step.id === draggedStepId)
  if (draggedIndex < 0) {
    return false
  }

  return dropIndex === slotIndex && normalizeDropIndex(dropIndex, draggedIndex) !== draggedIndex
}

function normalizeDropIndex(dropIndex: number, draggedIndex: number): number {
  return draggedIndex < dropIndex ? dropIndex - 1 : dropIndex
}
