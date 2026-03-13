import {
  type AppSnapshot,
  type ControllerInput,
  type MacroDocument,
  type MacroStep,
  INPUTS,
  PLAYBACK_MODES,
  STICKS
} from '@shared/contracts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

export function InspectorPanel(props: {
  selectedMacro?: MacroDocument
  selectedStep?: MacroStep
  onUpdateMacro: (transform: (macro: MacroDocument) => MacroDocument) => Promise<void>
  onUpdateStep: (transform: (step: MacroStep) => MacroStep) => Promise<void>
}): React.JSX.Element {
  const { selectedMacro, selectedStep, onUpdateMacro, onUpdateStep } = props

  return (
    <Card className="min-h-[620px] bg-card/92 backdrop-blur">
      <CardHeader>
        <CardTitle>Inspector</CardTitle>
        <CardDescription>Explicit edits only. The runner uses these exact events.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {!selectedMacro ? (
          <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">Select a macro to edit its metadata and steps.</div>
        ) : (
          <>
            <Field label="Name">
              <Input value={selectedMacro.name} onChange={(event) => void onUpdateMacro((macro) => ({ ...macro, name: event.target.value }))} />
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
              <Select value={selectedMacro.playbackMode} onValueChange={(value) => void onUpdateMacro((macro) => ({ ...macro, playbackMode: value as MacroDocument['playbackMode'] }))}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PLAYBACK_MODES.map((mode) => (
                    <SelectItem key={mode} value={mode}>
                      {mode}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Separator />
            {!selectedStep ? (
              <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">Select a step to edit its payload.</div>
            ) : (
              <StepInspector selectedStep={selectedStep} onUpdateStep={onUpdateStep} />
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}

export function RunLog(props: { logs: AppSnapshot['logs']; lastError?: string }): React.JSX.Element {
  const { logs, lastError } = props

  return (
    <Card className="bg-card/90 backdrop-blur">
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>Run Log</CardTitle>
            <CardDescription>Serial, runner, and command events in execution order.</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {lastError ? <Badge variant="destructive">{lastError}</Badge> : <Badge variant="outline">Healthy</Badge>}
            <Button size="sm" variant="outline" disabled={logs.length === 0} onClick={() => void window.switch2.copyLogs()}>
              Copy All
            </Button>
            <Button size="sm" variant="outline" disabled={logs.length === 0} onClick={() => void window.switch2.clearLogs()}>
              Clear
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <ScrollArea className="h-48 pr-4">
          <div className="space-y-3">
            {logs.map((entry) => (
              <div key={entry.id} className={cn('grid gap-1 rounded-xl border p-3', entry.level === 'error' ? 'border-destructive/40 bg-destructive/8' : 'border-border/70 bg-background/60')}>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant={entry.level === 'error' ? 'destructive' : 'outline'}>{entry.source}</Badge>
                  <span>{new Date(entry.at).toLocaleTimeString()}</span>
                </div>
                <p className="text-sm">{entry.message}</p>
              </div>
            ))}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}

function StepInspector(props: {
  selectedStep: MacroStep
  onUpdateStep: (transform: (step: MacroStep) => MacroStep) => Promise<void>
}): React.JSX.Element {
  const { selectedStep, onUpdateStep } = props

  return (
    <div className="space-y-4">
      <Field label="Step type">
        <Input value={selectedStep.type} disabled />
      </Field>
      {'input' in selectedStep && (
        <Field label="Input">
          <Select
            value={selectedStep.input}
            onValueChange={(value) => void onUpdateStep((step) => ('input' in step ? { ...step, input: value as ControllerInput } : step))}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {INPUTS.map((input) => (
                <SelectItem key={input} value={input}>
                  {input}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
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
                step.type === 'wait' ? { ...step, durationMs: Math.max(0, Number(event.target.value) || 0) } : step
              )
            }
          />
        </Field>
      )}
      {selectedStep.type === 'stick' && (
        <>
          <Field label="Stick">
            <Select
              value={selectedStep.stick}
              onValueChange={(value) => void onUpdateStep((step) => (step.type === 'stick' ? { ...step, stick: value as (typeof STICKS)[number] } : step))}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STICKS.map((stick) => (
                  <SelectItem key={stick} value={stick}>
                    {stick}
                  </SelectItem>
                ))}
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
                onChange={(event) => void onUpdateStep((step) => (step.type === 'stick' ? { ...step, x: clamp(Number(event.target.value) || 0) } : step))}
              />
            </Field>
            <Field label="Y">
              <Input
                type="number"
                min={-1}
                max={1}
                step={0.1}
                value={selectedStep.y}
                onChange={(event) => void onUpdateStep((step) => (step.type === 'stick' ? { ...step, y: clamp(Number(event.target.value) || 0) } : step))}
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
