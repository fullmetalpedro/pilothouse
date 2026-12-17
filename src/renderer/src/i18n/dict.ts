// Junta os dicionários de cada parte da interface.
import * as parts from './parts'

type Part = { en: Record<string, string>; fr: Record<string, string> }
const all = Object.values(parts as Record<string, Part>)
export const en: Record<string, string> = Object.assign({}, ...all.map((p) => p.en))
export const fr: Record<string, string> = Object.assign({}, ...all.map((p) => p.fr))
