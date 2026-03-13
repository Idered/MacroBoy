import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { app, dialog } from 'electron'

import {
  type MacroDocument,
  cloneMacro,
  createDefaultMacro,
  createId,
  validateMacroDocument
} from '../shared/contracts'

export class MacroStore {
  private readonly macroDir = join(app.getPath('userData'), 'macros')

  async loadAll(): Promise<MacroDocument[]> {
    await mkdir(this.macroDir, { recursive: true })
    const entries = await readdir(this.macroDir, { withFileTypes: true })
    const macros: MacroDocument[] = []

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) {
        continue
      }
      const content = await readFile(join(this.macroDir, entry.name), 'utf8')
      macros.push(validateMacroDocument(JSON.parse(content)))
    }

    if (macros.length === 0) {
      const sample = createDefaultMacro()
      await this.save(sample)
      return [sample]
    }

    return macros.sort((left, right) => left.name.localeCompare(right.name))
  }

  async save(macro: MacroDocument): Promise<MacroDocument> {
    const validated = validateMacroDocument(macro)
    await mkdir(this.macroDir, { recursive: true })
    await writeFile(this.filePath(validated.id), `${JSON.stringify(validated, null, 2)}\n`, 'utf8')
    return validated
  }

  async duplicate(id: string): Promise<MacroDocument> {
    const macro = await this.load(id)
    const copy = cloneMacro(macro)
    copy.id = createId('macro')
    copy.name = `${copy.name} Copy`
    copy.steps = copy.steps.map((step) => ({ ...step, id: createId('step') }))
    return this.save(copy)
  }

  async delete(id: string): Promise<void> {
    await unlink(this.filePath(id))
  }

  async importMacro(): Promise<MacroDocument | null> {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'Macro JSON', extensions: ['json'] }]
    })
    if (result.canceled || result.filePaths.length === 0) {
      return null
    }

    const content = await readFile(result.filePaths[0], 'utf8')
    const macro = validateMacroDocument(JSON.parse(content))
    const imported: MacroDocument = {
      ...macro,
      id: createId('macro'),
      name: `${macro.name} Imported`,
      steps: macro.steps.map((step) => ({ ...step, id: createId('step') }))
    }
    return this.save(imported)
  }

  async exportMacro(macro: MacroDocument): Promise<void> {
    const result = await dialog.showSaveDialog({
      defaultPath: `${basename(macro.name).replace(/\s+/g, '-').toLowerCase() || macro.id}.json`,
      filters: [{ name: 'Macro JSON', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) {
      return
    }

    await writeFile(result.filePath, `${JSON.stringify(macro, null, 2)}\n`, 'utf8')
  }

  async load(id: string): Promise<MacroDocument> {
    const content = await readFile(this.filePath(id), 'utf8')
    return validateMacroDocument(JSON.parse(content))
  }

  private filePath(id: string): string {
    return join(this.macroDir, `${id}.json`)
  }
}
