import { useEffect, useMemo, useState } from 'react'

import { type AppSnapshot, type MacroDocument, type MacroStep, createId } from '@shared/contracts'
import { MacroWorkbench } from '@/components/macro-workbench'

const EMPTY_SNAPSHOT: AppSnapshot = {
  macros: [],
  ports: [],
  transport: { connected: false, paired: false, portOpen: false },
  runner: { status: 'idle' },
  logs: []
}

function App(): React.JSX.Element {
  const [snapshot, setSnapshot] = useState<AppSnapshot>(EMPTY_SNAPSHOT)
  const [selectedMacroId, setSelectedMacroId] = useState<string>()
  const [selectedStepId, setSelectedStepId] = useState<string>()
  const [selectedPortPath, setSelectedPortPath] = useState('')

  useEffect(() => {
    let mounted = true
    void window.switch2.getSnapshot().then((next) => mounted && setSnapshot(next))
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
    if (!selectedPortPath && snapshot.ports[0]) {
      setSelectedPortPath(snapshot.ports[0].path)
    }
  }, [selectedMacroId, selectedPortPath, snapshot.macros, snapshot.ports, snapshot.transport.portPath])

  const selectedMacro = useMemo(
    () => snapshot.macros.find((macro) => macro.id === selectedMacroId) ?? snapshot.macros[0],
    [selectedMacroId, snapshot.macros]
  )

  const selectedStep = useMemo(
    () => selectedMacro?.steps.find((step) => step.id === selectedStepId) ?? selectedMacro?.steps[0],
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
      steps: macro.steps.map((step) => (step.id === selectedStep.id ? transform(cloneStep(step)) : step))
    }))
  }

  async function addStep(type: MacroStep['type']): Promise<void> {
    if (!selectedMacro) {
      return
    }
    const step: MacroStep =
      type === 'press' || type === 'release'
        ? { id: createId('step'), type, input: 'A' }
        : type === 'wait'
          ? { id: createId('step'), type, durationMs: 100 }
          : { id: createId('step'), type, stick: 'left', x: 0, y: 1 }

    await updateMacro((macro) => ({ ...macro, steps: [...macro.steps, step] }))
    setSelectedStepId(step.id)
  }

  async function removeSelectedStep(): Promise<void> {
    if (!selectedMacro || !selectedStep) {
      return
    }
    await updateMacro((macro) => ({
      ...macro,
      steps: macro.steps.filter((step) => step.id !== selectedStep.id)
    }))
  }

  return (
    <MacroWorkbench
      snapshot={snapshot}
      selectedMacro={selectedMacro}
      selectedStep={selectedStep}
      selectedPortPath={selectedPortPath}
      onSelectMacro={(macro) => {
        setSelectedMacroId(macro.id)
        setSelectedStepId(macro.steps[0]?.id)
      }}
      onSelectStep={setSelectedStepId}
      onSelectPort={setSelectedPortPath}
      onRefreshPorts={refreshPorts}
      onUpdateMacro={updateMacro}
      onUpdateStep={updateSelectedStep}
      onAddStep={addStep}
      onRemoveStep={removeSelectedStep}
    />
  )
}

function cloneStep(step: MacroStep): MacroStep {
  return JSON.parse(JSON.stringify(step)) as MacroStep
}

export default App
