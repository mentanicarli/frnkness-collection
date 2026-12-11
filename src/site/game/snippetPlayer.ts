/**
 * Проигрыватель отрезков для игры. Отдельный от главного плеера: свой
 * AudioContext, никакой статистики (не считается прослушиванием). Берём только
 * начало файла (Range), декодируем и запускаем отрезок в точный момент —
 * <audio> для отрезков по полсекунды слишком неточен. Если Range или
 * декодирование частичного файла не сработали — грузим файл целиком.
 */

/** Сколько байт начала файла хватает на 15 секунд даже при 320 кбит/с с запасом. */
export const SNIPPET_BYTES = 1_000_000

export type SnippetStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface SnippetPlayer {
    readonly status: SnippetStatus
    /** Разбудить звук: вызывать из нажатия кнопки. true — звук разрешён. */
    unlock(): Promise<boolean>
    /** Загрузить начало трека; повторный вызов с тем же адресом ничего не делает. */
    load(url: string): Promise<void>
    /** Играть отрезок с начала трека через delayMs; предыдущий останавливается. */
    play(lengthMs: number, delayMs?: number, onEnd?: () => void): void
    stop(): void
    /** Идёт ли сейчас звук. */
    isPlaying(): boolean
    dispose(): void
}

type Ctor = typeof AudioContext

function contextCtor(): Ctor | null {
    const w = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor }
    return w.AudioContext ?? w.webkitAudioContext ?? null
}

async function fetchBytes(url: string, partial: boolean, signal: AbortSignal): Promise<ArrayBuffer> {
    const res = await fetch(url, partial ? { headers: { Range: `bytes=0-${SNIPPET_BYTES - 1}` }, signal } : { signal })
    if (!res.ok && res.status !== 206) throw new Error(`http ${res.status}`)
    return res.arrayBuffer()
}

export function createSnippetPlayer(): SnippetPlayer {
    let ctx: AudioContext | null = null
    let buffer: AudioBuffer | null = null
    let loadedUrl = ''
    let loading: Promise<void> | null = null
    let loadingUrl = ''
    let abort: AbortController | null = null
    let source: AudioBufferSourceNode | null = null
    let endTimer: ReturnType<typeof setTimeout> | null = null
    let playingUntil = 0
    let disposed = false
    const self: SnippetPlayer = {
        status: 'idle',
        async unlock() {
            const C = contextCtor()
            if (!C || disposed) return false
            try {
                ctx ??= new C()
                if (ctx.state !== 'running') await ctx.resume()
                return ctx.state === 'running'
            } catch {
                return false
            }
        },
        load(url: string) {
            if (url === loadedUrl && buffer) return Promise.resolve()
            if (loading && url === loadingUrl) return loading
            abort?.abort()
            abort = new AbortController()
            const signal = abort.signal
            self.stop()
            buffer = null
            loadedUrl = ''
            loadingUrl = url
            ;(self as { status: SnippetStatus }).status = 'loading'
            const C = contextCtor()
            if (!C) {
                ;(self as { status: SnippetStatus }).status = 'error'
                return Promise.reject(new Error('no-audio'))
            }
            ctx ??= new C()
            const context = ctx
            const run = (async () => {
                let decoded: AudioBuffer | null = null
                try {
                    decoded = await context.decodeAudioData(await fetchBytes(url, true, signal))
                } catch (e) {
                    if (signal.aborted) throw e
                    decoded = await context.decodeAudioData(await fetchBytes(url, false, signal))
                }
                if (signal.aborted) throw new DOMException('aborted', 'AbortError')
                buffer = decoded
                loadedUrl = url
                ;(self as { status: SnippetStatus }).status = 'ready'
            })()
            const tracked = run.catch((e) => {
                if (loadingUrl === url && !signal.aborted) (self as { status: SnippetStatus }).status = 'error'
                throw e
            })
            loading = tracked
            tracked.then(
                () => {
                    if (loading === tracked) loading = null
                },
                () => {
                    if (loading === tracked) loading = null
                }
            )
            return tracked
        },
        play(lengthMs, delayMs = 0, onEnd) {
            if (!ctx || !buffer || disposed) return
            self.stop()
            const node = ctx.createBufferSource()
            node.buffer = buffer
            node.connect(ctx.destination)
            const length = Math.min(lengthMs / 1000, buffer.duration)
            const startAt = ctx.currentTime + Math.max(0, delayMs) / 1000
            node.start(startAt, 0, length)
            source = node
            playingUntil = performance.now() + Math.max(0, delayMs) + lengthMs
            endTimer = setTimeout(() => {
                if (source === node) {
                    source = null
                    onEnd?.()
                }
            }, Math.max(0, delayMs) + lengthMs + 30)
        },
        stop() {
            if (endTimer) clearTimeout(endTimer)
            endTimer = null
            if (source) {
                try {
                    source.stop()
                } catch {
                    /* уже остановлен */
                }
                source.disconnect()
                source = null
            }
            playingUntil = 0
        },
        isPlaying: () => source !== null && performance.now() < playingUntil,
        dispose() {
            disposed = true
            abort?.abort()
            self.stop()
            buffer = null
            const c = ctx
            ctx = null
            void c?.close().catch(() => undefined)
        }
    }
    return self
}
