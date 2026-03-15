import { useEffect, useMemo, useState } from 'react'

import {
  type AppSnapshot,
  type MacroDocument,
  type MacroStep,
  type WindowPlatform,
  createId
} from '@shared/contracts'
import { MacroWorkbench } from '@/components/macro-workbench'

const EMPTY_SNAPSHOT: AppSnapshot = {
  macros: [],
  ports: [],
  transport: { connected: false, paired: false, portOpen: false },
  runner: { status: 'idle' },
  settings: { logsEnabled: true, preferredPortPath: undefined },
  logs: []
}

function App(): React.JSX.Element {
  const [snapshot, setSnapshot] = useState<AppSnapshot>(EMPTY_SNAPSHOT)
  const [platform, setPlatform] = useState<WindowPlatform | null>(null)
  const [selectedMacroId, setSelectedMacroId] = useState<string>()
  const [selectedStepId, setSelectedStepId] = useState<string>()
  const [selectedPortPath, setSelectedPortPath] = useState('')
  const [nameFocusToken, setNameFocusToken] = useState(0)

  useEffect(() => {
    let mounted = true
    void window.switch2.getSnapshot().then((next) => mounted && setSnapshot(next))
    void window.switch2.getPlatform().then((next) => mounted && setPlatform(next))
    const unsubscribe = window.switch2.onSnapshot((next) => mounted && setSnapshot(next))
    return () => {
      mounted = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!selectedMacroId && snapshot.macros[0]) {
      setSelectedMacroId(snapshot.macros[0].id)
    }
    if (snapshot.transport.portPath) {
      setSelectedPortPath(snapshot.transport.portPath)
      return
    }
    if (!selectedPortPath && snapshot.settings.preferredPortPath) {
      setSelectedPortPath(snapshot.settings.preferredPortPath)
      return
    }
    if (!selectedPortPath && snapshot.ports[0]) {
      setSelectedPortPath(snapshot.ports[0].path)
    }
  }, [
    selectedMacroId,
    selectedPortPath,
    snapshot.macros,
    snapshot.ports,
    snapshot.settings.preferredPortPath,
    snapshot.transport.portPath
  ])

  const selectedMacro = useMemo(
    () => snapshot.macros.find((macro) => macro.id === selectedMacroId) ?? snapshot.macros[0],
    [selectedMacroId, snapshot.macros]
  )

  const selectedStep = useMemo(
    () =>
      selectedMacro?.steps.find((step) => step.id === selectedStepId) ?? selectedMacro?.steps[0],
    [selectedMacro, selectedStepId]
  )

  useEffect(() => {
    if (selectedMacro && selectedMacro.id !== selectedMacroId) {
      setSelectedMacroId(selectedMacro.id)
    }
    if (selectedStep && selectedStep.id !== selectedStepId) {
      setSelectedStepId(selectedStep.id)
    }
    if (!selectedStep && selectedStepId) {
      setSelectedStepId(undefined)
    }
  }, [selectedMacro, selectedMacroId, selectedStep, selectedStepId])

  async function refreshPorts(): Promise<void> {
    const ports = await window.switch2.listPorts()
    setSnapshot((current) => ({ ...current, ports }))
    if (!selectedPortPath && ports[0]) {
      setSelectedPortPath(ports[0].path)
    }
  }

  async function saveMacro(macro: MacroDocument): Promise<void> {
    await window.switch2.saveMacro(macro)
  }

  async function createMacro(): Promise<void> {
    const macro = await window.switch2.createMacro()
    setSelectedMacroId(macro.id)
    setSelectedStepId(macro.steps[0]?.id)
    setNameFocusToken((value) => value + 1)
  }

  async function updateMacro(transform: (macro: MacroDocument) => MacroDocument): Promise<void> {
    if (!selectedMacro) {
      return
    }
    await saveMacro(transform(structuredClone(selectedMacro)))
  }

  async function updateSelectedStep(transform: (step: MacroStep) => MacroStep): Promise<void> {
    if (!selectedMacro || !selectedStep) {
      return
    }
    await updateMacro((macro) => ({
      ...macro,
      steps: macro.steps.map((step) =>
        step.id === selectedStep.id ? transform(cloneStep(step)) : step
      )
    }))
  }

  async function addStep(type: MacroStep['type']): Promise<void> {
    if (!selectedMacro) {
      return
    }
    const step: MacroStep =
      type === 'press' || type === 'release' || type === 'tap'
        ? type === 'tap'
          ? { id: createId('step'), type, input: 'A', behavior: 'always', disabled: false }
          : { id: createId('step'), type, inputs: ['A'], disabled: false }
        : type === 'wait'
          ? { id: createId('step'), type, durationMs: 100, disabled: false }
          : type === 'stick'
            ? { id: createId('step'), type, stick: 'left', x: 0, y: 1, disabled: false }
            : type === 'jump' || type === 'call'
              ? {
                  id: createId('step'),
                  type,
                  macroId:
                    snapshot.macros.find((macro) => macro.id !== selectedMacro.id)?.id ??
                    selectedMacro.id,
                  disabled: false
                }
            : {
                id: createId('step'),
                type,
                durationMs: 100,
                disabled: false
              }

    await updateMacro((macro) => ({ ...macro, steps: [...macro.steps, step] }))
    setSelectedStepId(step.id)
  }

  async function removeSelectedStep(): Promise<void> {
    if (!selectedMacro || !selectedStep) {
      return
    }
    await removeStepById(selectedStep.id)
  }

  async function moveSelectedStep(
    stepId: string,
    targetStepId: string,
    position: 'before' | 'after'
  ): Promise<void> {
    if (!selectedMacro || stepId === targetStepId) {
      return
    }

    await updateMacro((macro) => ({
      ...macro,
      steps: reorderSteps(macro.steps, stepId, targetStepId, position)
    }))
    setSelectedStepId(stepId)
  }

  async function copySelectedStep(stepId: string, targetIndex: number): Promise<void> {
    if (!selectedMacro) {
      return
    }

    const sourceStep = selectedMacro.steps.find((step) => step.id === stepId)
    if (!sourceStep) {
      return
    }

    const copiedStep = { ...cloneStep(sourceStep), id: createId('step') }
    await updateMacro((macro) => ({
      ...macro,
      steps: insertStepCopy(macro.steps, copiedStep, targetIndex)
    }))
    setSelectedStepId(copiedStep.id)
  }

  async function duplicateStep(stepId: string): Promise<void> {
    if (!selectedMacro) {
      return
    }
    const sourceIndex = selectedMacro.steps.findIndex((step) => step.id === stepId)
    if (sourceIndex < 0) {
      return
    }
    await copySelectedStep(stepId, sourceIndex + 1)
  }

  async function removeStepById(stepId: string): Promise<void> {
    if (!selectedMacro) {
      return
    }

    const removedIndex = selectedMacro.steps.findIndex((step) => step.id === stepId)
    if (removedIndex < 0) {
      return
    }

    if (selectedStepId === stepId) {
      const nextSelectedStepId =
        selectedMacro.steps[removedIndex - 1]?.id ?? selectedMacro.steps[removedIndex + 1]?.id
      setSelectedStepId(nextSelectedStepId)
    }

    await updateMacro((macro) => ({
      ...macro,
      steps: macro.steps.filter((step) => step.id !== stepId)
    }))
  }

  return (
    <MacroWorkbench
      snapshot={snapshot}
      platform={platform}
      nameFocusToken={nameFocusToken}
      selectedMacro={selectedMacro}
      selectedStep={selectedStep}
      selectedPortPath={selectedPortPath}
      onCreateMacro={createMacro}
      onSelectMacro={(macro) => {
        setSelectedMacroId(macro.id)
        setSelectedStepId(macro.steps[0]?.id)
      }}
      onSelectStep={setSelectedStepId}
      onSelectPort={(path) => {
        setSelectedPortPath(path)
        void window.switch2.setPreferredPortPath(path)
      }}
      onRefreshPorts={refreshPorts}
      onUpdateMacro={updateMacro}
      onUpdateStep={updateSelectedStep}
      onAddStep={addStep}
      onCopyStep={copySelectedStep}
      onDuplicateStep={duplicateStep}
      onMoveStep={moveSelectedStep}
      onDeleteStep={removeStepById}
      onRemoveStep={removeSelectedStep}
    />
  )
}

function cloneStep(step: MacroStep): MacroStep {
  return JSON.parse(JSON.stringify(step)) as MacroStep
}

function reorderSteps(
  steps: MacroStep[],
  stepId: string,
  targetStepId: string,
  position: 'before' | 'after'
): MacroStep[] {
  const fromIndex = steps.findIndex((step) => step.id === stepId)
  const toIndex = steps.findIndex((step) => step.id === targetStepId)
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) {
    return steps
  }

  const nextSteps = [...steps]
  const [step] = nextSteps.splice(fromIndex, 1)
  const targetIndex = fromIndex < toIndex ? toIndex - 1 : toIndex
  const insertIndex = position === 'before' ? targetIndex : targetIndex + 1
  nextSteps.splice(insertIndex, 0, step)
  return nextSteps
}

function insertStepCopy(steps: MacroStep[], step: MacroStep, targetIndex: number): MacroStep[] {
  const nextSteps = [...steps]
  const insertIndex = Math.max(0, Math.min(targetIndex, nextSteps.length))
  nextSteps.splice(insertIndex, 0, step)
  return nextSteps
}

export default App
