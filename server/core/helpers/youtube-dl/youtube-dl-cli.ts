import { randomInt } from '@peertube/peertube-core-utils'
import { randomUUID } from 'crypto'
import { VideoResolution, VideoResolutionType } from '@peertube/peertube-models'
import { buildPath } from '@peertube/peertube-node-utils'
import { CONFIG } from '@server/initializers/config.js'
import { execa, Options as ExecaNodeOptions } from 'execa'
import { ensureDir, pathExists } from 'fs-extra/esm'
import { chmod, unlink, writeFile } from 'fs/promises'
import { OptionsOfBufferResponseBody } from 'got'
import { basename, dirname, isAbsolute, join } from 'path'
import { HttpImportProxyCookieModel } from '@server/models/http-import-proxy-cookie/http-import-proxy-cookie.js'
import { isYoutubeRateLimitError } from './youtube-rate-limit.js'
import { logger, loggerTagsFactory } from '../logger.js'
import { getProxy, isProxyEnabled } from '../proxy.js'
import { isBinaryResponse, unsafeSSRFGot } from '../requests.js'

type ProcessOptions = Pick<ExecaNodeOptions, 'cwd' | 'maxBuffer'>

const lTags = loggerTagsFactory('youtube-dl')

const youtubeDLBinaryPath = join(CONFIG.STORAGE.BIN_DIR, CONFIG.IMPORT.VIDEOS.HTTP.YOUTUBE_DL_RELEASE.NAME)

/** Host and port for logs only (drops userinfo from proxy URLs). */
/** Remove every `--cookies` / path pair (avoid clashing with DB-provided cookies). */
function stripCookiesArgs (args: string[]): string[] {
  const out: string[] = []

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--cookies' && i + 1 < args.length && args[i + 1] && !args[i + 1].startsWith('-')) {
      i++
      continue
    }
    out.push(args[i])
  }

  return out
}

/** Remove `--proxy` / URL pairs and `--proxy=...` (no DB pair: run without config-provided proxy). */
function stripProxyArgs (args: string[]): string[] {
  const out: string[] = []

  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a.startsWith('--proxy=')) continue
    if (a === '--proxy' && i + 1 < args.length && args[i + 1] && !args[i + 1].startsWith('-')) {
      i++
      continue
    }
    out.push(a)
  }

  return out
}

function shuffleInPlace<T> (items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1)
    const t = items[i]
    items[i] = items[j]
    items[j] = t
  }

  return items
}

function proxyHostPortForLog (proxyUrl: string): string {
  try {
    const u = new URL(proxyUrl)
    const port = u.port || (u.protocol === 'https:' ? '443' : u.protocol === 'http:' ? '80' : '')

    return port ? `${u.hostname}:${port}` : u.hostname
  } catch {
    return '[unparseable-proxy-url]'
  }
}

export class YoutubeDLCLI {
  /** Resolve relative paths after `--cookies` from app root (cwd may differ). */
  static expandCookiesArgPaths (additionalArgs: string[]): string[] {
    const result = [ ...additionalArgs ]

    for (let i = 0; i < result.length - 1; i++) {
      if (result[i] !== '--cookies') continue

      const p = result[i + 1]
      if (!p || p.startsWith('-')) continue

      result[i + 1] = isAbsolute(p) ? p : buildPath(p)
    }

    return result
  }

  static async safeGet () {
    if (!await pathExists(youtubeDLBinaryPath)) {
      await ensureDir(dirname(youtubeDLBinaryPath))

      await this.updateYoutubeDLBinary()
    }

    return new YoutubeDLCLI()
  }

  static async updateYoutubeDLBinary () {
    const url = CONFIG.IMPORT.VIDEOS.HTTP.YOUTUBE_DL_RELEASE.URL

    logger.info('Updating youtubeDL binary from %s.', url, lTags())

    const gotOptions: OptionsOfBufferResponseBody = {
      context: { bodyKBLimit: 100_000 },
      responseType: 'buffer'
    }

    if (process.env.YOUTUBE_DL_DOWNLOAD_BEARER_TOKEN) {
      gotOptions.headers = {
        authorization: 'Bearer ' + process.env.YOUTUBE_DL_DOWNLOAD_BEARER_TOKEN
      }
    }

    try {
      let gotResult = await unsafeSSRFGot(url, gotOptions)

      if (!isBinaryResponse(gotResult)) {
        const json = JSON.parse(Buffer.from(gotResult.rawBody).toString())
        const latest = json.filter(release => release.prerelease === false)[0]
        if (!latest) throw new Error('Cannot find latest release')

        const releaseName = CONFIG.IMPORT.VIDEOS.HTTP.YOUTUBE_DL_RELEASE.NAME
        const releaseAsset = latest.assets.find(a => a.name === releaseName)
        if (!releaseAsset) throw new Error(`Cannot find appropriate release with name ${releaseName} in release assets`)

        gotResult = await unsafeSSRFGot(releaseAsset.browser_download_url, gotOptions)
      }

      if (!isBinaryResponse(gotResult)) {
        throw new Error('Not a binary response')
      }

      await writeFile(youtubeDLBinaryPath, gotResult.body)

      if (!CONFIG.IMPORT.VIDEOS.HTTP.YOUTUBE_DL_RELEASE.PYTHON_PATH) {
        await chmod(youtubeDLBinaryPath, '744')
      }

      logger.info('youtube-dl updated %s.', youtubeDLBinaryPath, lTags())
    } catch (err) {
      logger.error('Cannot update youtube-dl from %s.', url, { err, ...lTags() })
    }
  }

  static getYoutubeDLVideoFormat (enabledResolutions: VideoResolutionType[], useBestFormat: boolean) {
    /**
     * list of format selectors in order or preference
     * see https://github.com/ytdl-org/youtube-dl#format-selection
     *
     * case #1 asks for a mp4 using h264 (avc1) and the exact resolution in the hope
     * of being able to do a "quick-transcode"
     * case #2 is the first fallback. No "quick-transcode" means we can get anything else (like vp9)
     * case #3 is the resolution-degraded equivalent of #1, and already a pretty safe fallback
     *
     * in any case we avoid AV1, see https://github.com/Chocobozzz/PeerTube/issues/3499
     */

    let result: string[] = []

    if (!useBestFormat) {
      const resolution = enabledResolutions.length === 0
        ? VideoResolution.H_720P
        : Math.max(...enabledResolutions)

      result = [
        `bestvideo[vcodec^=avc1][height=${resolution}]+bestaudio[ext=m4a]`, // case #1
        `bestvideo[vcodec!*=av01][vcodec!*=vp9.2][height=${resolution}]+bestaudio`, // case #2
        `bestvideo[vcodec^=avc1][height<=${resolution}]+bestaudio[ext=m4a]` // case #
      ]
    }

    return result.concat([
      'bestvideo[vcodec!*=av01][vcodec!*=vp9.2]+bestaudio',
      'best[vcodec!*=av01][vcodec!*=vp9.2]', // case fallback for known formats
      'bestvideo[ext=mp4]+bestaudio[ext=m4a]',
      'best' // Ultimate fallback
    ]).join('/')
  }

  private constructor () {
  }

  download (options: {
    url: string
    format: string
    output: string
    processOptions: ProcessOptions
    timeout?: number
    additionalYoutubeDLArgs?: string[]
  }) {
    let args = options.additionalYoutubeDLArgs || []
    args = args.concat([ '--merge-output-format', 'mp4', '-f', options.format, '-o', options.output ])

    return this.run({
      url: options.url,
      processOptions: options.processOptions,
      timeout: options.timeout,
      args
    })
  }

  async getInfo (options: {
    url: string
    format: string
    processOptions: ProcessOptions
    additionalYoutubeDLArgs?: string[]
  }) {
    const { url, format, additionalYoutubeDLArgs = [], processOptions } = options

    const completeArgs = additionalYoutubeDLArgs.concat([ '--dump-json', '-f', format ])

    const data = await this.run({ url, args: completeArgs, processOptions })
    if (!data) return undefined

    const info = data.map(d => JSON.parse(d))

    return info.length === 1
      ? info[0]
      : info
  }

  async getListInfo (options: {
    url: string
    latestVideosCount?: number
    processOptions: ProcessOptions
  }): Promise<{ upload_date: string, webpage_url: string }[]> {
    const additionalYoutubeDLArgs = [ '--skip-download', '--playlist-reverse' ]

    if (CONFIG.IMPORT.VIDEOS.HTTP.YOUTUBE_DL_RELEASE.NAME === 'yt-dlp') {
      // Optimize listing videos only when using yt-dlp because it is bugged with youtube-dl when fetching a channel
      additionalYoutubeDLArgs.push('--flat-playlist')
    }

    if (options.latestVideosCount !== undefined) {
      additionalYoutubeDLArgs.push('--playlist-end', options.latestVideosCount.toString())
    }

    const result = await this.getInfo({
      url: options.url,
      format: YoutubeDLCLI.getYoutubeDLVideoFormat([], false),
      processOptions: options.processOptions,
      additionalYoutubeDLArgs
    })

    if (!result) return result
    if (!Array.isArray(result)) return [ result ]

    return result
  }

  async getSubs (options: {
    url: string
    format: 'vtt'
    processOptions: ProcessOptions
  }) {
    const { url, format, processOptions } = options

    const args = [ '--skip-download', '--all-subs', `--sub-format=${format}` ]

    const data = await this.run({ url, args, processOptions })
    const files: string[] = []

    const skipString = '[info] Writing video subtitles to: '

    for (let i = 0, len = data.length; i < len; i++) {
      const line = data[i]

      if (line.startsWith(skipString)) {
        files.push(line.slice(skipString.length))
      }
    }

    return files
  }

  private async run (options: {
    url: string
    args: string[]
    timeout?: number
    processOptions: ProcessOptions
  }) {
    const enabledPairs = await HttpImportProxyCookieModel.listEnabledForImport()

    if (enabledPairs.length === 0) {
      const skippedRateLimited = await HttpImportProxyCookieModel.countEnabledRateLimited()

      if (skippedRateLimited > 0) {
        logger.warn(
          'HTTP import (youtube-dl): skipping %d rate limited DB proxy/cookie pair(s); none available for this import.',
          skippedRateLimited,
          { targetUrl: options.url, ...lTags() }
        )
      }

      return this.runSingleWithDbPair(null, options)
    }

      shuffleInPlace(enabledPairs)

      let lastErr: unknown
      for (const dbPair of enabledPairs) {
        try {
          return await this.runSingleWithDbPair(dbPair, options)
        } catch (err) {
          lastErr = err

          if (isYoutubeRateLimitError(err)) {
            await HttpImportProxyCookieModel.markRateLimited(dbPair.id)
            logger.warn(
              'HTTP import (youtube-dl): DB proxy/cookie pair marked as rate limited.',
              {
                httpImportProxyCookiePairId: dbPair.id,
                httpImportProxyCookieLabel: dbPair.label ?? undefined,
                targetUrl: options.url,
                ...lTags()
              }
            )
          }

          logger.warn(
            'HTTP import (youtube-dl): attempt with DB proxy/cookie pair failed, trying next pair or direct fallback.',
            {
              err,
              httpImportProxyCookiePairId: dbPair.id,
              httpImportProxyCookieLabel: dbPair.label ?? undefined,
              targetUrl: options.url,
              ...lTags()
            }
          )
        }
      }

      logger.warn(
        'HTTP import (youtube-dl): all %d DB proxy/cookie pair(s) failed; trying direct (no DB pair).',
        enabledPairs.length,
        { err: lastErr, targetUrl: options.url, ...lTags() }
      )

      return this.runSingleWithDbPair(null, options)
    }

  private async runSingleWithDbPair (
      dbPair: HttpImportProxyCookieModel | null,
      options: {
      url: string
      args: string[]
      timeout?: number
      processOptions: ProcessOptions
    }
  ) {
      const { url, args, timeout, processOptions } = options

      let cookieTempFile: string | undefined
      let httpImportProxyCookiePairId: number | undefined
      let httpImportProxyCookieLabel: string | null | undefined

      try {
        let additional = YoutubeDLCLI.expandCookiesArgPaths(CONFIG.IMPORT.VIDEOS.HTTP.YOUTUBE_DL_ADDITIONAL_ARGS || [])

        if (dbPair) {
          httpImportProxyCookiePairId = dbPair.id
          httpImportProxyCookieLabel = dbPair.label
          additional = stripCookiesArgs(additional)
          cookieTempFile = join(CONFIG.STORAGE.TMP_DIR, `yt-import-cookies-${randomUUID()}.txt`)
          await writeFile(cookieTempFile, dbPair.cookiesBody, { encoding: 'utf-8', mode: 0o600 })
          additional = [ '--cookies', cookieTempFile, ...additional ]
        } else {
          // No DB import proxy/cookie pair: ignore cookies/proxy from YAML additional args; no import list / env proxy.
          additional = stripProxyArgs(stripCookiesArgs(additional))
        }

        let completeArgs = this.wrapWithJSRuntimeOptions([ ...additional, ...args ])

        if (dbPair) {
          completeArgs = [ '--proxy', dbPair.proxyUrl ].concat(completeArgs)
        } else {
          completeArgs = this.wrapWithProxyOptions(completeArgs)
          completeArgs = await this.wrapWithCookiesOptions(completeArgs)
        }

        completeArgs = this.wrapWithIPOptions(completeArgs)
        completeArgs = this.wrapWithFFmpegOptions(completeArgs)

        const proxyIdx = completeArgs.findIndex((a, i) => i > 0 && completeArgs[i - 1] === '--proxy')
        const proxyArg = proxyIdx >= 0 ? completeArgs[proxyIdx] : undefined
        const cookiesIdx = completeArgs.indexOf('--cookies')
        const cookiesPath = cookiesIdx >= 0 ? completeArgs[cookiesIdx + 1] : undefined
        const configProxies = CONFIG.IMPORT.VIDEOS.HTTP.PROXIES
        const usedImportProxyList = Array.isArray(configProxies) && configProxies.length > 0
        const usedEnvProxy = !usedImportProxyList && isProxyEnabled()
        const usedDatabasePair = !!dbPair

        if (proxyArg) {
          logger.info(
            'HTTP import (youtube-dl): using proxy for this yt-dlp run (host:port %s).',
            proxyHostPortForLog(proxyArg),
            {
              proxySource: usedDatabasePair
                ? 'httpImportProxyCookie (database)'
                : usedImportProxyList
                  ? 'import.videos.http.proxies'
                  : usedEnvProxy
                    ? 'HTTP_PROXY or HTTPS_PROXY'
                    : 'cli-args',
              importProxyListSize: usedDatabasePair ? undefined : usedImportProxyList ? configProxies.length : 0,
              httpImportProxyCookiePairId: httpImportProxyCookiePairId,
              httpImportProxyCookieLabel: httpImportProxyCookieLabel ?? undefined,
              targetUrl: url,
              ...lTags()
            }
          )
        } else {
          logger.info(
            'HTTP import (youtube-dl): no proxy for this yt-dlp run (direct connection).',
            { targetUrl: url, ...lTags() }
          )
        }

        if (cookiesPath) {
          logger.info(
            'HTTP import (youtube-dl): using cookies file %s.',
            basename(cookiesPath),
            {
              cookiesFileBasename: basename(cookiesPath),
              cookiesResolvedPath: cookiesPath,
              httpImportProxyCookiePairId: httpImportProxyCookiePairId,
              targetUrl: url,
              ...lTags()
            }
          )
        } else {
          logger.info(
            'HTTP import (youtube-dl): no --cookies file for this yt-dlp run.',
            { targetUrl: url, ...lTags() }
          )
        }

        const subProcessBinary = CONFIG.IMPORT.VIDEOS.HTTP.YOUTUBE_DL_RELEASE.PYTHON_PATH || youtubeDLBinaryPath
        const subProcessArgs = [ ...completeArgs, url ]
        if (subProcessBinary !== youtubeDLBinaryPath) subProcessArgs.unshift(youtubeDLBinaryPath)

        const subProcess = execa(subProcessBinary, subProcessArgs, processOptions)

        if (timeout) {
          setTimeout(() => subProcess.kill(), timeout)
        }

        const output = await subProcess

        if (dbPair) {
          await HttpImportProxyCookieModel.clearRateLimited(dbPair.id)
        }

        logger.debug('Run youtube-dl command.', { command: output.command, ...lTags() })

        return output.stdout
          ? output.stdout.trim().split(/\r?\n/)
          : undefined
      } finally {
        if (cookieTempFile) {
          await unlink(cookieTempFile).catch(() => {})
        }
      }
    }

  private wrapWithJSRuntimeOptions (args: string[]) {
      if (CONFIG.IMPORT.VIDEOS.HTTP.YOUTUBE_DL_RELEASE.NAME === 'yt-dlp') {
        return [ '--js-runtimes', 'node:' + process.execPath ].concat(args)
      }

      return args
    }

  private wrapWithProxyOptions (args: string[]) {
      const config = CONFIG.IMPORT.VIDEOS.HTTP.PROXIES
      const configProxyEnabled = Array.isArray(config) && config.length !== 0

      if (configProxyEnabled || isProxyEnabled()) {
        const proxy = configProxyEnabled
          ? config[randomInt(0, config.length)]
          : getProxy()

        logger.debug('Using proxy %s for YoutubeDL', proxy, lTags())

        return [ '--proxy', proxy ].concat(args)
      }

      return args
    }

  private wrapWithIPOptions (args: string[]) {
      if (CONFIG.IMPORT.VIDEOS.HTTP.FORCE_IPV4) {
        logger.debug('Force ipv4 for YoutubeDL')

        return [ '--force-ipv4' ].concat(args)
      }

      return args
    }

  private async wrapWithCookiesOptions (args: string[]) {
      if (!CONFIG.IMPORT.VIDEOS.HTTP.COOKIES.ENABLED) {
        return args
      }

      const cookiesPath = join(CONFIG.STORAGE.TMP_PERSISTENT_DIR, 'youtube-cookies.txt')

      if (!await pathExists(cookiesPath)) {
        logger.error(
          'yt-dlp cookies are enabled but the cookies file %s does not exist. Continuing without cookies.',
          cookiesPath,
          lTags()
        )

        return args
      }

      logger.debug('Using cookies file %s for YoutubeDL', cookiesPath, lTags())

      return [ '--cookies', cookiesPath ].concat(args)
    }

  private wrapWithFFmpegOptions (args: string[]) {
      if (process.env.FFMPEG_PATH) {
        logger.debug('Using ffmpeg location %s for YoutubeDL', process.env.FFMPEG_PATH, lTags())

        return [ '--ffmpeg-location', process.env.FFMPEG_PATH ].concat(args)
      }

      return args
    }
  }
