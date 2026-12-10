import coverage from './fontCoverage.json' with { type: 'json' }

// Derived from the shipped manifests; tests require exact coverage equality.
const phoneticPoints = new Set(coverage.phoneticCodepoints)
// Shard boundaries matter for font downloads. Only the union matters for lookup.
const rareRanges = coverage.rareHanRanges.map((range) => {
  const [start, end = start] = range
    .slice(2)
    .split('-')
    .map((value) => parseInt(value, 16))
  return [start, end]
})

export function fontFamilyForCharacter(char) {
  const cp = String(char).codePointAt(0)
  if (cp >= rareRanges[0][0] && rareRanges.some(([start, end]) => cp >= start && cp <= end))
    return 'Fangji Rare Han'
  // Basic ASCII has a safe system-font fallback; non-ASCII glyphs are checked
  // against the shipped subsets, including IPA, superscripts and combining marks.
  if (cp > 0x7f && phoneticPoints.has(cp)) return 'Fangji Phonetic'
  return ''
}

export function charsRequiringFont(texts) {
  const unique = new Set()
  for (const text of texts) for (const char of String(text ?? '')) unique.add(char)
  return [...unique].filter((char) => fontFamilyForCharacter(char))
}

// Kept for existing callers that specifically need Han coverage.
export function rareCharacters(texts) {
  return charsRequiringFont(texts).filter(
    (char) => fontFamilyForCharacter(char) === 'Fangji Rare Han'
  )
}

export function codePointLabel(char) {
  return `U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`
}

export async function unavailableRareCharacters(chars, fonts) {
  if (!fonts?.load) return chars
  const checks = await Promise.all(
    chars.map(async (char) => {
      try {
        const family = fontFamilyForCharacter(char)
        if (!family) return null
        const faces = await fonts.load(`16px "${family}"`, char)
        return faces.length ? null : char
      } catch {
        return char
      }
    })
  )
  return checks.filter(Boolean)
}
