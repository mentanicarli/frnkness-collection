<template>
  <div class="shell shell-narrow social-page game-page" data-testid="game-page">
    <p class="social-kicker">Игра</p>
    <h1 class="social-h1">Угадай трек</h1>
    <p class="social-meta">Слушай короткий отрезок и угадывай трек. С каждой попыткой он длиннее: 0,5 → 1 → 2 → 4 → 8 → 15 секунд.</p>

    <ul class="gm-modes">
      <li>
        <RouterLink class="gm-mode gm-mode-daily" :class="dailyState.kind" :to="{ name: 'game-solo', params: { mode: 'daily' } }" data-testid="mode-daily">
          <span class="gm-mode-badge" data-testid="daily-state">{{ dailyState.text }}</span>
          <span class="gm-mode-name">Ежедневный</span>
          <span class="gm-mode-text">Трек дня — один для всех. Новый каждый день в полночь по Москве.</span>
          <span class="gm-mode-foot">
            <span v-if="streak > 0" class="gm-streak" data-testid="daily-streak">🔥 серия {{ streak }}</span>
            <span class="gm-mode-time">{{ dailyState.kind === 'new' ? 'Играть' : `Новый через ${untilNext}` }}</span>
          </span>
        </RouterLink>
      </li>
      <li>
        <RouterLink class="gm-mode" :to="{ name: 'game-solo', params: { mode: 'free' } }" data-testid="mode-free">
          <span class="gm-mode-badge">без ограничений</span>
          <span class="gm-mode-name">Свободная игра</span>
          <span class="gm-mode-text">Любые треки подряд: весь каталог, один релиз или избранное.</span>
          <span class="gm-mode-foot"><span class="gm-mode-time">Играть</span></span>
        </RouterLink>
      </li>
    </ul>

    <section class="settings-section gm-contest" aria-labelledby="gm-contest">
      <h2 id="gm-contest">Соревнование</h2>
      <p class="acc-hint">Зайдите в игру вместе, слушайте одни и те же отрезки и отвечайте на скорость. Очки — за быстрый ответ, в конце — таблица.</p>

      <p v-if="unavailable" class="acc-alert acc-alert-info" data-testid="contest-unavailable">Соревнование пока недоступно. Одиночные режимы работают.</p>
      <template v-else>
        <p v-if="roomBlocked" class="acc-alert acc-alert-info" data-testid="contest-blocked">Ты сейчас в комнате прослушивания. Выйди из неё, чтобы играть.</p>
        <div v-if="mine" class="gm-return" data-testid="contest-return">
          <RouterLink class="acc-btn acc-btn-primary" :to="{ name: 'game-room', params: { id: mine.room_id } }">Вернуться в игру</RouterLink>
          <span class="acc-hint">Игра <NickWithTag :user-id="mine.owner.id" :nick="mine.owner.nick" /> · {{ mine.rounds }} раундов</span>
        </div>
        <template v-else-if="!roomBlocked">
          <div class="gm-create">
            <div class="gm-field">
              <span class="gm-label">Раундов</span>
              <div class="gm-choices" role="radiogroup" aria-label="Раундов">
                <label v-for="n in ROUND_OPTIONS" :key="n" class="gm-choice"><input v-model.number="rounds" type="radio" :value="n"> {{ n }}</label>
              </div>
            </div>
            <div class="gm-field">
              <span class="gm-label">Откуда треки</span>
              <div class="gm-choices" role="radiogroup" aria-label="Источник треков">
                <label class="gm-choice"><input v-model="sourceKind" type="radio" value="all"> Весь каталог</label>
                <label class="gm-choice"><input v-model="sourceKind" type="radio" value="release"> Один релиз</label>
                <label class="gm-choice"><input v-model="sourceKind" type="radio" value="favorites"> Моё избранное</label>
              </div>
              <select v-if="sourceKind === 'release'" v-model="releaseId" class="acc-input gm-select" aria-label="Релиз">
                <option v-for="r in releaseOptions" :key="r.id" :value="r.id">{{ r.title }}</option>
              </select>
            </div>
            <p v-if="createError" class="acc-alert acc-alert-error" role="alert" data-testid="contest-error">{{ createError }}</p>
            <div class="social-actions">
              <button class="acc-btn acc-btn-primary" type="button" :disabled="game.busy" data-testid="contest-create" @click="create">Создать игру</button>
            </div>
          </div>
        </template>

        <div v-if="invites.length" class="gm-invites" data-testid="contest-invites">
          <h3 class="gm-label">Приглашения</h3>
          <ul class="user-list">
            <UserRow v-for="inv in invites" :key="inv.room_id" :user="inv.from" :sub="`зовёт в игру · ${inv.rounds} раундов`">
              <button class="acc-btn acc-btn-primary acc-btn-sm" type="button" :disabled="game.busy || roomBlocked" @click="enter(inv.room_id)">Войти</button>
            </UserRow>
          </ul>
        </div>
      </template>
    </section>
  </div>
</template>

<script setup lang="ts">
// Главная «Угадай трек»: режимы, создание соревнования, приглашения и возврат в свою игру.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { releases } from '@/config'
import { errorText } from '../social/api'
import { showNotice } from '../social/notice'
import { room } from '../rooms'
import { game, games } from '../game'
import { gameApi, isGameUnavailable, type GameInvite, type GameMine } from '../game/api'
import type { GameSource } from '../game/guess'
import { poolFor } from '../game/guess'
import { ROUND_OPTIONS } from '../game/steps'
import { favorites } from '../social/favorites'
import { dailyTrackId, catalogTrackIds, mskDay } from '../game/daily'
import { loadProgress, loadStats, visibleStreak } from '../game/dailyStore'
import { roundStatus, newRound, winAttempt } from '../game/soloGame'
import NickWithTag from '../components/NickWithTag.vue'
import UserRow from '../components/UserRow.vue'

const router = useRouter()
const rounds = ref<number>(10)
const sourceKind = ref<GameSource['kind']>('all')
const releaseOptions = Object.entries(releases)
  .filter(([, r]) => !r.upcoming)
  .map(([id, r]) => ({ id, title: r.title }))
const releaseId = ref(releaseOptions[0]?.id ?? '')
const createError = ref('')
const unavailable = ref(false)
const mine = ref<GameMine | null>(null)
const invites = ref<GameInvite[]>([])
const roomBlocked = ref(!!room.roomId)

// Состояние «Ежедневного» берём из этого браузера.
const storage = (() => {
  try {
    return window.localStorage
  } catch {
    return null
  }
})()
const nowMs = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | null = null
const stats = loadStats(storage)
const day = computed(() => mskDay(nowMs.value))
const streak = computed(() => visibleStreak(stats, day.value))
const dailyState = computed<{ kind: 'new' | 'won' | 'lost' | 'going'; text: string }>(() => {
  const id = dailyTrackId(catalogTrackIds(releases), day.value)
  const attempts = loadProgress(storage, day.value).attempts
  if (!id || !attempts.length) return { kind: 'new', text: 'сегодня не сыграно' }
  const r = newRound(id, attempts)
  const st = roundStatus(r)
  if (st === 'won') return { kind: 'won', text: `угадано с ${winAttempt(r)} попытки` }
  if (st === 'lost') return { kind: 'lost', text: 'сегодня не угадано' }
  return { kind: 'going', text: `идёт: попыток ${attempts.length} из 6` }
})
const untilNext = computed(() => {
  const left = Math.max(0, 86_400_000 - ((nowMs.value + 3 * 3_600_000) % 86_400_000))
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(Math.floor(left / 3_600_000))}:${p(Math.floor(left / 60_000) % 60)}:${p(Math.floor(left / 1000) % 60)}`
})

onMounted(async () => {
  ticker = setInterval(() => (nowMs.value = Date.now()), 1000)
  try {
    const [m, list] = await Promise.all([gameApi.my(), gameApi.invitesList()])
    mine.value = m
    invites.value = list
  } catch (e) {
    if (isGameUnavailable(e)) unavailable.value = true
  }
})

onBeforeUnmount(() => {
  if (ticker) clearInterval(ticker)
})

async function create() {
  const source: GameSource = sourceKind.value === 'release' ? { kind: 'release', releaseId: releaseId.value } : { kind: sourceKind.value }
  const pool = poolFor(releases, source, [...favorites.ids])
  if (pool.length < rounds.value) {
    createError.value = `В этом источнике всего ${pool.length} треков, а для ${rounds.value} раундов нужно не меньше. Выбери меньше раундов или другой источник.`
    return
  }
  createError.value = ''
  await games.enableSound()
  const id = await games.create(rounds.value, source)
  if (id) void router.push({ name: 'game-room', params: { id } })
  else if (game.status === 'unavailable') unavailable.value = true
  else createError.value = game.error
}

async function enter(id: string) {
  try {
    await games.enableSound()
    if (await games.open(id)) {
      void gameApi.inviteDismiss(id).catch(() => undefined)
      void router.push({ name: 'game-room', params: { id } })
    } else showNotice(game.error || errorText(null), true)
  } catch (e) {
    showNotice(errorText(e), true)
  }
}
</script>
