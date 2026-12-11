<template>
  <div class="shell shell-narrow social-page game-page" data-testid="game-solo-page">
    <p class="social-kicker"><RouterLink :to="{ name: 'game' }" class="gm-back">Угадай трек</RouterLink></p>
    <h1 class="social-h1">{{ mode === 'daily' ? 'Ежедневный' : 'Свободная игра' }}</h1>
    <p v-if="mode === 'daily'" class="social-meta" data-testid="daily-meta">
      Трек дня — один для всех, новый каждый день в полночь по Москве.<template v-if="streak > 0"> Серия: {{ streak }}.</template>
    </p>

    <section v-if="mode === 'free' && !round" class="settings-section" data-testid="free-setup">
      <h2>Откуда брать треки</h2>
      <div class="gm-choices" role="radiogroup" aria-label="Источник треков">
        <label class="gm-choice"><input v-model="sourceKind" type="radio" value="all"> Весь каталог</label>
        <label class="gm-choice"><input v-model="sourceKind" type="radio" value="release"> Один релиз</label>
        <label class="gm-choice"><input v-model="sourceKind" type="radio" value="favorites"> Моё избранное</label>
      </div>
      <select v-if="sourceKind === 'release'" v-model="releaseId" class="acc-input gm-select" aria-label="Релиз" data-testid="free-release">
        <option v-for="r in releaseOptions" :key="r.id" :value="r.id">{{ r.title }}</option>
      </select>
      <p v-if="setupError" class="acc-alert acc-alert-error" role="alert" data-testid="free-error">{{ setupError }}</p>
      <div class="social-actions" style="margin-top: 1rem;">
        <button class="acc-btn acc-btn-primary" type="button" data-testid="free-start" @click="startFree">Играть</button>
      </div>
    </section>

    <p v-if="mode === 'daily' && !round" class="acc-alert acc-alert-error" role="alert" data-testid="daily-empty">Не удалось выбрать трек дня: каталог пуст.</p>

    <template v-if="round">
      <div class="gm-play">
        <AttemptRows :attempts="round.attempts" :current="step" :finished="status !== 'playing'" />

        <template v-if="status === 'playing'">
          <StepBar :step="step" :playing="playing" :play-key="playKey" :length-ms="STEP_LENGTHS_MS[step]" />
          <div class="gm-controls">
            <button class="gm-play-btn" type="button" :disabled="audio !== 'ready'" :aria-label="playing ? 'Играет' : `Играть ${stepLabel(step)}`" data-testid="game-play" @click="play">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            </button>
          </div>
          <p v-if="audio === 'loading'" class="acc-hint" data-testid="game-loading">Загружаем звук…</p>
          <p v-else-if="audio === 'error'" class="acc-alert acc-alert-error" role="alert" data-testid="game-audio-error">
            Не удалось загрузить звук.
            <button class="acc-link" type="button" @click="loadAudio">Повторить</button>
          </p>
          <GuessInput :disabled="audio !== 'ready'" :exclude="wrongIds" @guess="guess" />
          <div class="social-actions gm-skip">
            <button class="acc-btn acc-btn-sm" type="button" :disabled="audio !== 'ready'" data-testid="game-skip" @click="skip">
              Пропустить<template v-if="step < 5"> · следующий отрезок {{ stepLabel(step + 1) }}</template>
            </button>
          </div>
        </template>

        <section v-else class="gm-result" data-testid="game-result">
          <p class="social-kicker">Итоги</p>
          <div class="gm-result-track">
            <img v-if="target.cover" class="gm-result-cover" :src="target.cover" :srcset="coverSrcset(target.cover)" sizes="96px" alt="" width="96" height="96">
            <div>
              <p class="gm-result-title" data-testid="game-answer">{{ target.title }}</p>
              <p class="gm-result-sub">{{ target.releaseTitle }}</p>
              <p class="gm-result-verdict" :class="status" data-testid="game-verdict">
                {{ status === 'won' ? `Угадано с попытки ${won} из 6` : 'Не угадано' }}
              </p>
            </div>
          </div>
          <div class="social-actions" style="margin-top: 1rem;">
            <button v-if="mode === 'daily'" class="acc-btn acc-btn-primary" type="button" data-testid="game-share" @click="share">Поделиться результатом</button>
            <button v-else class="acc-btn acc-btn-primary" type="button" data-testid="game-next" @click="nextFree">Следующий трек</button>
            <RouterLink v-if="target.releaseId" class="acc-btn" :to="trackLocation" data-testid="game-open-track">Открыть трек</RouterLink>
          </div>
          <dl v-if="mode === 'daily'" class="gm-stats" data-testid="daily-stats">
            <div><dt>Серия</dt><dd>{{ streak }}</dd></div>
            <div><dt>Лучшая</dt><dd>{{ stats.best }}</dd></div>
            <div><dt>Сыграно</dt><dd>{{ stats.played }}</dd></div>
            <div><dt>Угадано</dt><dd>{{ stats.played ? Math.round((stats.won / stats.played) * 100) : 0 }}%</dd></div>
          </dl>
          <p v-if="mode === 'daily'" class="acc-hint" data-testid="daily-next">Следующий трек дня — через {{ untilNext }}.</p>
        </section>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
// «Угадай трек» в одиночку: «Ежедневный» (один трек на всех в сутки по Москве,
// прогресс и серия — в этом браузере) и «Свободная игра» (любые треки подряд).
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { releases } from '@/config'
import { coverSrcset } from '@/utils/cover'
import { getTrackSlug } from '@/utils/slug'
import { siteRoot } from '@/utils/share'
import { showNotice } from '../social/notice'
import { trackInfo } from '../social/tracks'
import { favorites } from '../social/favorites'
import { audioUrlOf, pauseMainPlayer, soloSnippets } from '../game'
import { catalogTrackIds, dailyTrackId, mskDay } from '../game/daily'
import { loadProgress, loadStats, recordDay, saveProgress, saveStats, visibleStreak, type DailyStats } from '../game/dailyStore'
import { pickRandom, poolFor, type GameSource } from '../game/guess'
import { applyGuess, applySkip, currentStep, newRound, roundStatus, shareLine, winAttempt, type SoloRound } from '../game/soloGame'
import { STEP_LENGTHS_MS, stepLabel } from '../game/steps'
import AttemptRows from '../components/AttemptRows.vue'
import GuessInput from '../components/GuessInput.vue'
import StepBar from '../components/StepBar.vue'

const route = useRoute()
const mode = computed<'daily' | 'free'>(() => (route.params.mode === 'daily' ? 'daily' : 'free'))

const storage = (() => {
  try {
    return window.localStorage
  } catch {
    return null
  }
})()

const round = ref<SoloRound | null>(null)
const day = ref(mskDay(Date.now()))
const stats = ref<DailyStats>(loadStats(storage))
const audio = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
const playing = ref(false)
const playKey = ref(0)
const nowMs = ref(Date.now())
const setupError = ref('')

const sourceKind = ref<GameSource['kind']>('all')
const releaseOptions = Object.entries(releases)
  .filter(([, r]) => !r.upcoming)
  .map(([id, r]) => ({ id, title: r.title }))
const releaseId = ref(releaseOptions[0]?.id ?? '')
const played: string[] = []

const status = computed(() => (round.value ? roundStatus(round.value) : 'playing'))
const step = computed(() => (round.value ? currentStep(round.value) : 0))
const won = computed(() => (round.value ? winAttempt(round.value) : null))
const target = computed(() => trackInfo(round.value?.targetId ?? ''))
const wrongIds = computed(() => (round.value?.attempts ?? []).flatMap((a) => (a.kind === 'wrong' ? [a.guessId] : [])))
const streak = computed(() => visibleStreak(stats.value, day.value))
const trackLocation = computed(() => {
  const info = target.value
  const track = info.releaseId ? releases[info.releaseId]?.tracks[info.trackIndex] : null
  return { name: 'track', params: { releaseId: info.releaseId ?? '', slug: track ? getTrackSlug(track) : '' } }
})
const untilNext = computed(() => {
  const msk = nowMs.value + 3 * 3_600_000
  const left = Math.max(0, 86_400_000 - (msk % 86_400_000))
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(Math.floor(left / 3_600_000))}:${p(Math.floor(left / 60_000) % 60)}:${p(Math.floor(left / 1000) % 60)}`
})

let ticker: ReturnType<typeof setInterval> | null = null
let endTimer: ReturnType<typeof setTimeout> | null = null

function initDaily() {
  day.value = mskDay(Date.now())
  const id = dailyTrackId(catalogTrackIds(releases), day.value)
  if (!id) {
    round.value = null
    return
  }
  round.value = newRound(id, loadProgress(storage, day.value).attempts)
  void loadAudio()
}

async function loadAudio() {
  const id = round.value?.targetId
  const url = id ? audioUrlOf(id) : null
  if (!url) {
    audio.value = 'error'
    return
  }
  audio.value = 'loading'
  try {
    await soloSnippets.load(url)
    if (round.value?.targetId === id) audio.value = 'ready'
  } catch {
    if (round.value?.targetId === id) audio.value = 'error'
  }
}

function stopSound() {
  if (endTimer) clearTimeout(endTimer)
  soloSnippets.stop()
  playing.value = false
}

async function play() {
  if (!round.value || status.value !== 'playing' || audio.value !== 'ready') return
  pauseMainPlayer()
  if (!(await soloSnippets.unlock())) {
    showNotice('Браузер не разрешил звук — нажми ещё раз', true)
    return
  }
  const len = STEP_LENGTHS_MS[step.value]
  playKey.value++
  playing.value = true
  soloSnippets.play(len, 0, () => {
    playing.value = false
  })
}

function persist() {
  if (mode.value !== 'daily' || !round.value) return
  saveProgress(storage, { day: day.value, attempts: round.value.attempts })
  if (roundStatus(round.value) !== 'playing') {
    stats.value = recordDay(stats.value, day.value, roundStatus(round.value) === 'won')
    saveStats(storage, stats.value)
  }
}

function afterChange() {
  persist()
  stopSound()
  if (status.value === 'playing') void play()
}

function guess(id: string) {
  if (!round.value || status.value !== 'playing') return
  round.value = applyGuess(round.value, id, releases)
  afterChange()
}
function skip() {
  if (!round.value || status.value !== 'playing') return
  round.value = applySkip(round.value)
  afterChange()
}

function startFree() {
  const source: GameSource = sourceKind.value === 'release' ? { kind: 'release', releaseId: releaseId.value } : { kind: sourceKind.value }
  const pool = poolFor(releases, source, [...favorites.ids])
  if (!pool.length) {
    setupError.value = sourceKind.value === 'favorites' ? 'В избранном пока нет треков из каталога.' : 'В этом источнике нет треков.'
    return
  }
  setupError.value = ''
  nextFree(pool)
}
let freePool: string[] = []
function nextFree(pool?: string[]) {
  if (Array.isArray(pool)) freePool = pool
  stopSound()
  const id = pickRandom(freePool, played)
  if (!id) return
  played.push(id)
  if (played.length >= freePool.length) played.length = 0
  round.value = newRound(id)
  void loadAudio()
}

async function share() {
  if (!round.value) return
  const text = shareLine(round.value, `Угадай трек · ${new Date(day.value * 86_400_000).toISOString().slice(0, 10)}`, `${siteRoot()}#/game`)
  try {
    await navigator.clipboard.writeText(text)
    showNotice('Результат скопирован')
  } catch {
    showNotice('Не удалось скопировать — выдели результат вручную', true)
  }
}

function onVisible() {
  if (document.visibilityState === 'visible' && mode.value === 'daily' && mskDay(Date.now()) !== day.value) initDaily()
}

onMounted(() => {
  if (mode.value === 'daily') initDaily()
  ticker = setInterval(() => (nowMs.value = Date.now()), 1000)
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => {
  stopSound()
  if (ticker) clearInterval(ticker)
  document.removeEventListener('visibilitychange', onVisible)
})
watch(mode, () => {
  stopSound()
  round.value = null
  if (mode.value === 'daily') initDaily()
})
</script>
