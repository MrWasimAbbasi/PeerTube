import { ExecaError } from 'execa'

export function isYoutubeRateLimitStderr (stderr: string) {
  if (stderr.includes(' 429 ') || stderr.includes('HTTP Error 429')) return true

  return stderr.includes('Sign in to confirm you') && stderr.includes('not a bot')
}

export function isYoutubeRateLimitError (err: unknown) {
  return isYoutubeRateLimitStderr(extractErrorOutput(err))
}

function extractErrorOutput (err: unknown): string {
  if (!err || typeof err !== 'object') return ''

  const parts: string[] = []
  const execaErr = err as ExecaError

  if (typeof execaErr.stderr === 'string') parts.push(execaErr.stderr)
  if (typeof execaErr.stdout === 'string') parts.push(execaErr.stdout)
  if (typeof execaErr.message === 'string') parts.push(execaErr.message)

  if ('cause' in err && err.cause) {
    parts.push(extractErrorOutput(err.cause))
  }

  return parts.join('\n')
}
