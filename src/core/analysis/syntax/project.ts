/** يبني نماذج كل ملفات المشروع المدعومة بالتوازي ضمن سقف، ويتخطى ما لا قواعد له. */

import type { FileEntry } from '../../domain/events'
import { buildFileModel, type FileModel } from './model'
import { syntaxLangOf } from './parser'

const MAX_FILES = 600
const MAX_BYTES = 400_000

export async function buildModels(files: FileEntry[], texts: Map<string, string>): Promise<FileModel[]> {
  const targets = files
    .filter((file) => file.kind === 'text' && file.zone === 'project' && syntaxLangOf(file.path) && (texts.get(file.path)?.length ?? 0) <= MAX_BYTES)
    .slice(0, MAX_FILES)
  const models: FileModel[] = []
  for (const file of targets) {
    const text = texts.get(file.path)
    if (text == null) continue
    const model = await buildFileModel(file.path, text).catch(() => null)
    if (model) models.push(model)
  }
  return models
}
