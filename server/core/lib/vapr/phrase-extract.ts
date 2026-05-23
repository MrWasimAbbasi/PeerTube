const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'as', 'by', 'with',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did',
  'will', 'would', 'could', 'should', 'may', 'might', 'must', 'can', 'this', 'that', 'these',
  'those', 'it', 'its', 'they', 'them', 'their', 'we', 'our', 'you', 'your', 'i', 'me', 'my',
  'he', 'him', 'his', 'she', 'her', 'who', 'what', 'which', 'when', 'where', 'why', 'how', 'all',
  'any', 'both', 'each', 'few', 'more', 'most', 'other', 'some', 'such', 'no', 'nor', 'not',
  'only', 'own', 'same', 'so', 'than', 'too', 'very', 'just', 'also', 'now', 'here', 'there',
  'then', 'once', 'if', 'because', 'until', 'while', 'about', 'into', 'through', 'during',
  'before', 'after', 'above', 'below', 'up', 'down', 'out', 'off', 'over', 'under', 'again',
  'further', 'once', 'yeah', 'yep', 'okay', 'ok', 'uh', 'um', 'like', 'really', 'actually',
  'something', 'anything', 'everything', 'nothing', 'someone', 'anyone', 'everyone'
])

const PROMO_RE = [
  /\bfree trial\b/i,
  /\b% off\b/i,
  /\bpatreon\b/i,
  /\bsponsor\b/i,
  /\bgiveaway\b/i,
  /\bpersonal information\b/i,
  /\bdata broker\b/i,
  /\bvisit (our )?website\b/i,
  /\bopt-?out\b/i,
  /\bsubscribe\b/i,
  /\bdiscount code\b/i,
  /\bcode:\s*\w+/i
]

function stripHtml (text: string) {
  return String(text || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/www\.\S+/gi, ' ')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, ' ')
    .replace(/-{3,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizePhrase (raw: string) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^\w\s$%.'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function isPromoPhrase (phrase: string) {
  return PROMO_RE.some(re => re.test(phrase))
}

function isValidPhrase (phrase: string) {
  if (!phrase || phrase.length < 3 || phrase.length > 255) return false
  if (/\n/.test(phrase)) return false
  const tokens = phrase.split(/\s+/).filter(Boolean)
  if (!tokens.length) return false
  if (tokens.length === 1 && STOPWORDS.has(tokens[0])) return false
  if (tokens.every(t => STOPWORDS.has(t))) return false
  if (isPromoPhrase(phrase)) return false
  const nonAscii = (phrase.match(/[^\x00-\x7F]/g) || []).length
  if (nonAscii / phrase.length > 0.15) return false
  return true
}

function extractPhrasesFromText (text: string, { maxPhrases = 120 }: { maxPhrases?: number } = {}) {
  const plain = stripHtml(text)
  if (!plain) return []

  const phrases = new Set<string>()

  const add = (raw: string) => {
    const p = normalizePhrase(raw)
    if (isValidPhrase(p)) phrases.add(p)
  }

  for (const chunk of plain.split(/[.!?\n|;]+/)) {
    const part = chunk.trim()
    if (!part) continue
    add(part)
    const words = part.split(/\s+/).filter(w => w && !STOPWORDS.has(w.toLowerCase()))
    for (let n = 2; n <= 4; n++) {
      for (let i = 0; i <= words.length - n; i++) {
        add(words.slice(i, i + n).join(' '))
      }
    }
  }

  return [ ...phrases ].slice(0, maxPhrases)
}

function parseVttPlain (vtt: string) {
  if (!vtt) return ''
  const lines: string[] = []
  for (const raw of String(vtt).split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const upper = line.toUpperCase()
    if (upper.startsWith('WEBVTT') || upper.startsWith('NOTE') || upper.startsWith('STYLE')) continue
    if (line.includes('-->')) continue
    if (/^\d+$/.test(line)) continue
    lines.push(line.replace(/<[^>]+>/g, ' '))
  }
  return stripHtml(lines.join(' '))
}

export {
  STOPWORDS,
  stripHtml,
  normalizePhrase,
  isValidPhrase,
  extractPhrasesFromText,
  parseVttPlain
}
