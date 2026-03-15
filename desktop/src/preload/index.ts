import { contextBridge, ipcRenderer } from 'electron'

import type {
  AppApi,
  AppSnapshot,
  MacroDocument,
  MacroStep,
  WindowControlAction
} from '../shared/contracts'

const switch2: AppApi = {
  getSnapshot: () => ipcRenderer.invoke('app:getSnapshot'),
  getPlatform: () => ipcRenderer.invoke('app:getPlatform'),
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
  setLogsEnabled: (enabled: boolean) => ipcRenderer.invoke('app:setLogsEnabled', enabled),
  setPreferredPortPath: (path: string) => ipcRenderer.invoke('app:setPreferredPortPath', path),
  copyLogs: () => ipcRenderer.invoke('app:copyLogs'),
  copyText: (text: string) => ipcRenderer.invoke('app:copyText', text),
  windowControl: (action: WindowControlAction) => ipcRenderer.invoke('app:windowControl', action),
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
