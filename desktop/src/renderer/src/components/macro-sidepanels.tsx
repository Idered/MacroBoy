import { useEffect, useRef, useState } from 'react'
import {
  type AppSnapshot,
  canRepeatStep,
  type ControllerInput,
  type MacroDocument,
  type MacroStep,
  INPUTS,
  PLAYBACK_MODES,
  STICKS,
  TAP_BEHAVIORS,
  buildExternalCommandUrl,
  normalizeControllerInputs
} from '@shared/contracts'
import { ChevronDown, ChevronUp, Copy, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput
} from '@/components/ui/input-group'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader
} from '@/components/ui/sidebar'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'

export function InspectorPanel(props: {
  macros: MacroDocument[]
  nameFocusToken: number
  selectedMacro?: MacroDocument
  selectedStep?: MacroStep
  onUpdateMacro: (transform: (macro: MacroDocument) => MacroDocument) => Promise<void>
  onUpdateStep: (transform: (step: MacroStep) => MacroStep) => Promise<void>
}): React.JSX.Element {
  const { macros, nameFocusToken, selectedMacro, selectedStep, onUpdateMacro, onUpdateStep } = props
  const nameInputRef = useRef<HTMLInputElement>(null)
  const lastNameFocusTokenRef = useRef(0)
  const [nameDraft, setNameDraft] = useState('')
  const toggleUrl = selectedMacro
    ? buildExternalCommandUrl({ action: 'toggle', macroId: selectedMacro.id })
    : ''

  useEffect(() => {
    setNameDraft(selectedMacro?.name ?? '')
  }, [selectedMacro?.id, selectedMacro?.name])

  useEffect(() => {
    if (!selectedMacro || nameFocusToken === 0 || nameFocusToken === lastNameFocusTokenRef.current) {
      return
    }
    lastNameFocusTokenRef.current = nameFocusToken
    nameInputRef.current?.focus()
    nameInputRef.current?.select()
  }, [nameFocusToken, selectedMacro])

  async function commitNameDraft(): Promise<void> {
    if (!selectedMacro) {
      return
    }

    const nextName = nameDraft.trim()
    if (!nextName) {
      setNameDraft(selectedMacro.name)
      return
    }
    if (nextName === selectedMacro.name) {
      return
    }

    await onUpdateMacro((macro) => ({ ...macro, name: nextName }))
  }

  return (
    <Sidebar className="border-l border-sidebar-border">
      <SidebarHeader>
        <h2>Macro</h2>
      </SidebarHeader>
      <SidebarContent>
        <ScrollArea className="min-h-0 flex-1">
          {!selectedMacro ? (
            <div className="p-4">
              <div className="rounded-xl border border-dashed border-sidebar-border p-4 text-sm text-sidebar-foreground/70">
                Select a macro to edit its metadata and steps.
              </div>
            </div>
          ) : (
            <>
              <SidebarGroup>
                <SidebarGroupContent>
                  <Field label="Name">
                    <Input
                      ref={nameInputRef}
                      value={nameDraft}
                      onChange={(event) => setNameDraft(event.target.value)}
                      onBlur={() => void commitNameDraft()}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          void commitNameDraft()
                          event.currentTarget.blur()
                        }
                        if (event.key === 'Escape') {
                          setNameDraft(selectedMacro.name)
                          event.currentTarget.blur()
                        }
                      }}
                    />
                  </Field>
                  <Field label="Tags">
                    <Input
                      value={selectedMacro.tags.join(', ')}
                      onChange={(event) =>
                        void onUpdateMacro((macro) => ({
                          ...macro,
                          tags: event.target.value
                            .split(',')
                            .map((tag) => tag.trim())
                            .filter(Boolean)
                        }))
                      }
                    />
                  </Field>
                  <Field label="Playback mode">
                    <ToggleGroup
                      type="single"
                      variant="outline"
                      value={selectedMacro.playbackMode}
                      className="w-full"
                      onValueChange={(value) => {
                        if (!value) {
                          return
                        }
                        void onUpdateMacro((macro) => ({
                          ...macro,
                          playbackMode: value as MacroDocument['playbackMode']
                        }))
                      }}
                    >
                      {PLAYBACK_MODES.map((mode) => (
                        <ToggleGroupItem key={mode} value={mode} className="flex-1 capitalize">
                          {mode}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </Field>
                  <Field label="Toggle URL">
                    <InputGroup>
                      <InputGroupInput value={toggleUrl} readOnly />
                      <InputGroupAddon align="inline-end">
                        <InputGroupButton
                          size="sm"
                          variant="ghost"
                          onClick={() => void window.switch2.copyText(toggleUrl)}
                        >
                          Copy
                        </InputGroupButton>
                      </InputGroupAddon>
                    </InputGroup>
                  </Field>
                </SidebarGroupContent>
              </SidebarGroup>
              <SidebarGroup>
                <SidebarGroupLabel>
                  <h2>Step</h2>
                </SidebarGroupLabel>
                <SidebarGroupContent>
                  {!selectedStep ? (
                    <div className="rounded-xl border border-dashed border-sidebar-border p-4 text-sm text-sidebar-foreground/70">
                      Select a step to edit its payload.
                    </div>
                  ) : (
                    <StepInspector
                      macros={macros}
                      currentMacroId={selectedMacro.id}
                      selectedStep={selectedStep}
                      onUpdateStep={onUpdateStep}
                    />
                  )}
                </SidebarGroupContent>
              </SidebarGroup>
            </>
          )}
        </ScrollArea>
      </SidebarContent>
    </Sidebar>
  )
}

export function RunLog(props: {
  logs: AppSnapshot['logs']
  logsEnabled: boolean
  collapsed: boolean
  onToggleCollapse: () => void
}): React.JSX.Element {
  const { logs, logsEnabled, collapsed, onToggleCollapse } = props
  const ToggleIcon = collapsed ? ChevronUp : ChevronDown

  return (
    <Collapsible
      open={!collapsed}
      onOpenChange={(open) => {
        if (open === collapsed) {
          onToggleCollapse()
        }
      }}
      className="h-full min-h-0"
    >
      <Card className="h-full min-h-0 gap-0 rounded-none border-0 bg-transparent py-0 shadow-none ring-0">
        <CardHeader className={cn('gap-0 border-b border-border py-2', collapsed && 'pb-3')}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col">
              <h2>
                <CollapsibleTrigger asChild>
                  <button type="button" className="flex w-fit items-center gap-1.5 text-left">
                    <ToggleIcon className="size-3.5 text-muted-foreground" />
                    <span>Logs</span>
                  </button>
                </CollapsibleTrigger>
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <ToggleGroup
                type="single"
                variant="outline"
                value={logsEnabled ? 'on' : 'off'}
                onValueChange={(value) => {
                  if (!value) {
                    return
                  }
                  void window.switch2.setLogsEnabled(value === 'on')
                }}
              >
                <ToggleGroupItem value="on">On</ToggleGroupItem>
                <ToggleGroupItem value="off">Off</ToggleGroupItem>
              </ToggleGroup>
              <Button
                size="icon-sm"
                variant="outline"
                title="Copy all logs"
                aria-label="Copy all logs"
                disabled={!logsEnabled || logs.length === 0}
                onClick={() => void window.switch2.copyLogs()}
              >
                <Copy />
              </Button>
              <Button
                size="icon-sm"
                variant="outline"
                title="Clear logs"
                aria-label="Clear logs"
                disabled={!logsEnabled || logs.length === 0}
                onClick={() => void window.switch2.clearLogs()}
              >
                <Trash2 />
              </Button>
            </div>
          </div>
        </CardHeader>
        <CollapsibleContent className="min-h-0 flex-1 data-[state=closed]:hidden">
          <CardContent className="min-h-0 flex-1 px-0 py-0">
            <ScrollArea className="h-full">
              <div className="flex flex-col">
                {logs.map((entry) => (
                  <div
                    key={entry.id}
                    className={cn(
                      'flex items-center gap-3 border-b px-3 py-2 last:border-b-0',
                      entry.level === 'error'
                        ? 'border-destructive/20 bg-destructive/5'
                        : 'border-border/70'
                    )}
                  >
                    <div className="shrink-0">
                      <Badge variant={entry.level === 'error' ? 'destructive' : 'outline'}>
                        {entry.source}
                      </Badge>
                    </div>
                    <p className="min-w-0 flex-1 text-sm leading-5">{entry.message}</p>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {new Date(entry.at).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </CardContent>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  )
}

function StepInspector(props: {
  macros: MacroDocument[]
  currentMacroId: string
  selectedStep: MacroStep
  onUpdateStep: (transform: (step: MacroStep) => MacroStep) => Promise<void>
}): React.JSX.Element {
  const { macros, currentMacroId, selectedStep, onUpdateStep } = props

  return (
    <div className="flex flex-col gap-4">
      <Field label="State">
        <ToggleGroup
          type="single"
          variant="outline"
          value={selectedStep.disabled ? 'disabled' : 'enabled'}
          className="w-full"
          onValueChange={(value) => {
            if (!value) {
              return
            }
            void onUpdateStep((step) => ({ ...step, disabled: value === 'disabled' }))
          }}
        >
          <ToggleGroupItem value="enabled" className="flex-1">
            Enabled
          </ToggleGroupItem>
          <ToggleGroupItem value="disabled" className="flex-1">
            Disabled
          </ToggleGroupItem>
        </ToggleGroup>
      </Field>
      {(selectedStep.type === 'press' || selectedStep.type === 'release') && (
        <Field label="Buttons">
          <ToggleGroup
            type="multiple"
            variant="outline"
            value={selectedStep.inputs}
            className="grid w-full grid-cols-3 gap-2 sm:grid-cols-4"
            spacing={2}
            onValueChange={(value) => {
              const inputs = normalizeControllerInputs(value as ControllerInput[])
              if (inputs.length === 0) {
                return
              }
              void onUpdateStep((step) =>
                step.type === 'press' || step.type === 'release' ? { ...step, inputs } : step
              )
            }}
          >
            {INPUTS.map((input) => (
              <ToggleGroupItem key={input} value={input} className="justify-center">
                {input}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
      )}
      {selectedStep.type === 'tap' && (
        <Field label="Button">
          <ToggleGroup
            type="single"
            variant="outline"
            value={selectedStep.input}
            className="grid w-full grid-cols-3 gap-2 sm:grid-cols-4"
            spacing={2}
            onValueChange={(value) => {
              if (!value) {
                return
              }
              void onUpdateStep((step) =>
                step.type === 'tap' ? { ...step, input: value as ControllerInput } : step
              )
            }}
          >
            {INPUTS.map((input) => (
              <ToggleGroupItem key={input} value={input} className="justify-center">
                {input}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
      )}
      {selectedStep.type === 'tap' && (
        <Field label="Loop behavior">
          <ToggleGroup
            type="single"
            variant="outline"
            value={selectedStep.behavior}
            className="w-full"
            onValueChange={(value) => {
              if (!value) {
                return
              }
              void onUpdateStep((step) =>
                step.type === 'tap'
                  ? { ...step, behavior: value as (typeof TAP_BEHAVIORS)[number] }
                  : step
              )
            }}
          >
            <ToggleGroupItem value="always" className="flex-1">
              Every cycle
            </ToggleGroupItem>
            <ToggleGroupItem value="once" className="flex-1">
              First cycle only
            </ToggleGroupItem>
          </ToggleGroup>
        </Field>
      )}
      {canRepeatStep(selectedStep) && (
        <Field label="Repeat for (ms)">
          <Input
            type="number"
            min={0}
            placeholder="Off"
            value={selectedStep.repeatForMs ?? ''}
            onChange={(event) => {
              const nextValue = event.target.value
              void onUpdateStep((step) =>
                canRepeatStep(step)
                  ? {
                      ...step,
                      repeatForMs:
                        nextValue === '' ? undefined : Math.max(0, Number(nextValue) || 0)
                    }
                  : step
              )
            }}
          />
        </Field>
      )}
      {selectedStep.type === 'wait' && (
        <Field label="Duration (ms)">
          <Input
            type="number"
            min={0}
            value={selectedStep.durationMs}
            onChange={(event) =>
              void onUpdateStep((step) =>
                step.type === 'wait'
                  ? { ...step, durationMs: Math.max(0, Number(event.target.value) || 0) }
                  : step
              )
            }
          />
        </Field>
      )}
      {(selectedStep.type === 'jump' || selectedStep.type === 'call') && (
        <Field label={selectedStep.type === 'call' ? 'Call macro' : 'Go to macro'}>
          <Select
            value={selectedStep.macroId}
            onValueChange={(value) =>
              void onUpdateStep((step) =>
                step.type === 'jump' || step.type === 'call' ? { ...step, macroId: value } : step
              )
            }
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" className="w-(--radix-select-trigger-width)">
              <SelectGroup>
                {macros
                  .filter(
                    (macro) => macro.id === selectedStep.macroId || macro.id !== currentMacroId
                  )
                  .map((macro) => (
                    <SelectItem key={macro.id} value={macro.id}>
                      <span className="truncate">{macro.name}</span>
                    </SelectItem>
                  ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      )}
      {selectedStep.type === 'stick' && (
        <>
          <Field label="Stick">
            <Select
              value={selectedStep.stick}
              onValueChange={(value) =>
                void onUpdateStep((step) =>
                  step.type === 'stick'
                    ? { ...step, stick: value as (typeof STICKS)[number] }
                    : step
                  )
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" className="w-(--radix-select-trigger-width)">
                <SelectGroup>
                  {STICKS.map((stick) => (
                    <SelectItem key={stick} value={stick}>
                      {stick}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="X">
              <Input
                type="number"
                min={-1}
                max={1}
                step={0.1}
                value={selectedStep.x}
                onChange={(event) =>
                  void onUpdateStep((step) =>
                    step.type === 'stick'
                      ? { ...step, x: clamp(Number(event.target.value) || 0) }
                      : step
                  )
                }
              />
            </Field>
            <Field label="Y">
              <Input
                type="number"
                min={-1}
                max={1}
                step={0.1}
                value={selectedStep.y}
                onChange={(event) =>
                  void onUpdateStep((step) =>
                    step.type === 'stick'
                      ? { ...step, y: clamp(Number(event.target.value) || 0) }
                      : step
                  )
                }
              />
            </Field>
          </div>
        </>
      )}
    </div>
  )
}

function Field(props: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="grid gap-2">
      <Label>{props.label}</Label>
      {props.children}
    </div>
  )
}

function clamp(value: number): number {
  return Math.max(-1, Math.min(1, value))
}
