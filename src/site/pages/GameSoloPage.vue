<template>
  <div class="shell shell-narrow social-page game-page game-fit" data-testid="game-solo-page">
    <div class="gm-screen">
      <header class="gm-top">
        <RouterLink :to="{ name: 'game' }" class="gm-back" aria-label="К режимам игры">← Угадай трек</RouterLink>
        <span class="gm-top-title">{{ mode === 'daily' ? 'Ежедневный' : 'Свободная игра' }}</span>
        <span class="gm-top-actions">
          <span v-if="mode === 'daily' && streak > 0" class="gm-streak" title="Серия дней" data-testid="daily-streak">🔥 {{ streak }}</span>
          <button class="gm-help" type="button" aria-label="Как играть" data-testid="game-intro-open" @click="introOpen = true">?</button>
        </span>
      </header>

      <div v-if="mode === 'free'" class="gm-source" data-testid="free-source">
        <label class="gm-source-label" for="gm-source-select">Треки:</label>
        <select id="gm-source-select" v-model="sourceValue" class="gm-source-select" data-testid="free-source-select" @change="applySource">
          <option value="all">Весь каталог</option>
          <option value="favorites">Моё избранное</option>
          <option v-for="r in releaseOptions" :key="r.id" :value="`release:${r.id}`">{{ r.title }}</option>
        </select>
      </div>
      <p v-if="setupError" class="acc-alert acc-alert-error" role="alert" data-testid="free-error">{{ setupError }}</p>
      <p v-if="mode === 'daily' && !round" class="acc-alert acc-alert-error" role="alert" data-testid="daily-empty">Не удалось выбрать трек дня: каталог пуст.</p>

      <div v-if="round" class="gm-play">
        <AttemptRows :attempts="round.attempts" :current="step" :finished="status !== 'playing'" />

        <template v-if="status === 'playing'">
          <StepBar :step="step" :playing="playing" :play-key="playKey" />
          <div class="gm-controls">
            <PlayButton :playing="playing" :disabled="audio !== 'ready'" :label="playing ? 'Играет' : `Играть ${stepLabel(step)}`" @play="play" />
          </div>
          <p v-if="audio === 'loading'" class="gm-note" data-testid="game-loading">Загружаем звук…</p>
          <p v-else-if="audio === 'error'" class="gm-note bad" role="alert" data-testid="game-audio-error">
            Не удалось загрузить звук.
            <button class="acc-link" type="button" @click="loadAudio">Повторить</button>
          </p>
          <GuessInput :disabled="audio !== 'ready'" :exclude="wrongIds" @guess="guess" />
          <button class="gm-skip" type="button" :disabled="audio !== 'ready'" data-testid="game-skip" @click="skip">
            Пропустить<template v-if="step < 5"> · +{{ stepLabel(step + 1) }}</template>
          </button>
        </template>

        <section v-else class="gm-result" data-testid="game-result">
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
          <div class="gm-result-actions">
            <button v-if="mode === 'daily'" class="acc-btn acc-btn-primary" type="button" data-testid="game-share" @click="share">Поделиться</button>
            <button v-else class="acc-btn acc-btn-primary" type="button" data-testid="game-next" @click="nextFree">Следующий трек</button>
            <RouterLink v-if="target.releaseId" class="acc-btn" :to="trackLocation" data-testid="game-open-track">Открыть трек</RouterLink>
          </div>
          <dl v-if="mode === 'daily'" class="gm-stats" data-testid="daily-stats">
            <div><dt>Серия</dt><dd>{{ streak }}</dd></div>
            <div><dt>Лучшая</dt><dd>{{ stats.best }}</dd></div>
            <div><dt>Сыграно</dt><dd>{{ stats.played }}</dd></div>
            <div><dt>Угадано</dt><dd>{{ stats.played ? Math.round((stats.won / stats.played) * 100) : 0 }}%</dd></div>
          </dl>
          <p v-if="mode === 'daily'" class="gm-note" data-testid="daily-next">Следующий трек дня — через {{ untilNext }}</p>
        </section>
      </div>
    </div>
    <GameIntro :open="introOpen" @close="closeIntro" />
  </div>
</template>

<script setup lang="ts">
// «Угадай трек» в одиночку: «Ежедневный» (один трек на всех в сутки по Москве,
// прогресс и серия — в этом браузере) и «Свободная игра» (любые треки подряд).
// Игра помещается в один экран и стоит по центру.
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
import { introSeen, markIntroSeen } from '../game/intro'
import { pickRandom, poolFor, type GameSource } from '../game/guess'
import { applyGuess, applySkip, currentStep, newRound, roundStatus, shareLine, winAttempt, type SoloRound } from '../game/soloGame'
import { STEP_LENGTHS_MS, stepLabel } from '../game/steps'
import AttemptRows from '../components/AttemptRows.vue'
import GameIntro from '../components/GameIntro.vue'
import GuessInput from '../components/GuessInput.vue'
import PlayButton from '../components/PlayButton.vue'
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
const introOpen = ref(!introSeen(storage))

const sourceValue = ref('all')
const releaseOptions = Object.entries(releases)
  .filter(([, r]) => !r.upcoming)
  .map(([id, r]) => ({ id, title: r.title }))
const played: string[] = []
let freePool: string[] = []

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

function closeIntro() {
  introOpen.value = false
  markIntroSeen(storage)
}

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
  playKey.value++
  playing.value = true
  soloSnippets.play(STEP_LENGTHS_MS[step.value], 0, () => {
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

/** Источник свободной игры выбран (или игра только открылась): новый пул и новый трек. */
function applySource() {
  const v = sourceValue.value
  const source: GameSource = v.startsWith('release:') ? { kind: 'release', releaseId: v.slice(8) } : v === 'favorites' ? { kind: 'favorites' } : { kind: 'all' }
  const pool = poolFor(releases, source, [...favorites.ids])
  if (!pool.length) {
    setupError.value = source.kind === 'favorites' ? 'В избранном пока нет треков из каталога.' : 'В этом источнике нет треков.'
    return
  }
  setupError.value = ''
  freePool = pool
  played.length = 0
  nextFree()
}
function nextFree() {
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

function start() {
  stopSound()
  round.value = null
  setupError.value = ''
  if (mode.value === 'daily') initDaily()
  else applySource()
}

onMounted(() => {
  start()
  ticker = setInterval(() => (nowMs.value = Date.now()), 1000)
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => {
  stopSound()
  if (ticker) clearInterval(ticker)
  document.removeEventListener('visibilitychange', onVisible)
})
watch(mode, start)
</script>
