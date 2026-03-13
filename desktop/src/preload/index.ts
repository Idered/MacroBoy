import { contextBridge, ipcRenderer } from 'electron'

import type { AppApi, AppSnapshot, MacroDocument, MacroStep } from '../shared/contracts'

const switch2: AppApi = {
  getSnapshot: () => ipcRenderer.invoke('app:getSnapshot'),
  createMacro: () => ipcRenderer.invoke('app:createMacro'),
  saveMacro: (macro: MacroDocument) => ipcRenderer.invoke('app:saveMacro', macro),
  duplicateMacro: (id: string) => ipcRenderer.invoke('app:duplicateMacro', id),
  deleteMacro: (id: string) => ipcRenderer.invoke('app:deleteMacro', id),
  importMacro: () => ipcRenderer.invoke('app:importMacro'),
  exportMacro: (id: string) => ipcRenderer.invoke('app:exportMacro', id),
  listPorts: () => ipcRenderer.invoke('app:listPorts'),
  connectPort: (path: string) => ipcRenderer.invoke('app:connectPort', path),
  disconnectPort: () => ipcRenderer.invoke('app:disconnectPort'),
  runMacro: (id: string) => ipcRenderer.invoke('app:runMacro', id),
  toggleMacro: (id: string) => ipcRenderer.invoke('app:toggleMacro', id),
  stopMacro: () => ipcRenderer.invoke('app:stopMacro'),
  stepMacro: (id: string, stepId: string) => ipcRenderer.invoke('app:stepMacro', id, stepId),
  sendDirectStep: (step: MacroStep) => ipcRenderer.invoke('app:sendDirectStep', step),
  clearLogs: () => ipcRenderer.invoke('app:clearLogs'),
  copyLogs: () => ipcRenderer.invoke('app:copyLogs'),
  onSnapshot: (callback: (snapshot: AppSnapshot) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: AppSnapshot): void =>
      callback(snapshot)
    ipcRenderer.on('app:snapshot', listener)
    return () => ipcRenderer.removeListener('app:snapshot', listener)
  }
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('switch2', switch2)
  } catch (error) {
    console.error(error)
  }
} else {
  const legacyWindow = window as Window & typeof globalThis & { switch2: AppApi }
  legacyWindow.switch2 = switch2
}
