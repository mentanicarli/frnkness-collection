<template>
  <div class="shell shell-narrow social-page game-page game-fit game-room" data-testid="game-room-page">
    <div class="gm-screen">
      <!-- Ещё не в игре: карточка и кнопка «Войти» (нажатие — разрешение на звук) -->
      <template v-if="!view">
        <div class="gm-top">
          <RouterLink :to="{ name: 'game' }" class="gm-back">← Угадай трек</RouterLink>
          <span class="gm-top-title">Соревнование</span>
          <span></span>
        </div>
        <p v-if="loading || game.status === 'loading'" class="gm-note">Загрузка…</p>
        <p v-else-if="game.status === 'unavailable'" class="acc-alert acc-alert-info" data-testid="room-unavailable">Соревнование пока недоступно.</p>
        <p v-else-if="game.status === 'closed'" class="acc-alert acc-alert-info" data-testid="room-closed">{{ game.error || 'Игра закрыта.' }}</p>
        <p v-else-if="!info" class="acc-alert acc-alert-info" data-testid="room-missing">Игра закрыта или такой ссылки нет.</p>
        <section v-else class="gm-card gm-join">
          <p class="gm-join-title">Игра <NickWithTag :user-id="info.owner.id" :nick="info.owner.nick" /></p>
          <p class="gm-note">{{ info.rounds }} раундов · {{ info.players }} в игре</p>
          <p v-if="info.kicked" class="acc-alert acc-alert-error" data-testid="room-kicked">Тебя выгнали из этой игры.</p>
          <p v-else-if="info.finished" class="acc-alert acc-alert-info">Игра уже закончилась.</p>
          <p v-else-if="room.roomId" class="acc-alert acc-alert-info">Ты в комнате прослушивания. Выйди из неё, чтобы играть.</p>
          <template v-else>
            <p v-if="info.started" class="gm-note">Игра уже идёт — можно зайти, очки пойдут со следующего раунда.</p>
            <p v-if="game.error" class="acc-alert acc-alert-error" role="alert">{{ game.error }}</p>
            <div class="social-actions" style="margin-top: 1rem; justify-content: center;">
              <button class="acc-btn acc-btn-primary" type="button" :disabled="game.busy" data-testid="room-join" @click="join">Войти в игру</button>
              <RouterLink class="acc-btn" :to="{ name: 'game' }">Не сейчас</RouterLink>
            </div>
          </template>
        </section>
      </template>

      <template v-else>
        <div class="gm-top">
          <RouterLink :to="{ name: 'game' }" class="gm-back">← Угадай трек</RouterLink>
          <span class="gm-top-title">Соревнование</span>
          <span class="gm-top-actions">
            <button class="gm-help" type="button" aria-label="Как играть" data-testid="game-intro-open" @click="introOpen = true">?</button>
          </span>
        </div>
        <p v-if="game.offline" class="acc-alert acc-alert-error" role="alert" data-testid="room-offline">Нет связи с сервером. Игра идёт — пробуем подключиться…</p>

        <!-- Сбор игроков -->
        <template v-if="view.phase === 'lobby'">
          <h1 class="gm-title" data-testid="room-title">Игра {{ view.owner.nick }}</h1>
          <p class="gm-note" data-testid="room-meta">{{ view.rounds }} раундов · {{ sourceText }} · {{ activeMembers.length }} из {{ MAX_PLAYERS }}</p>
          <ul class="gm-lobby" aria-label="Игроки">
            <li v-for="m in activeMembers" :key="m.user.id" class="gm-lobby-card" :class="{ off: !m.online }" data-testid="user-row">
              <UserAvatar :avatar="m.user.avatar" :nick="m.user.nick" :user-id="m.user.id" :size="3.5" :cover-of="coverOf" />
              <span class="gm-lobby-nick"><NickWithTag :user-id="m.user.id" :nick="m.user.nick" /></span>
              <span class="gm-lobby-sub">{{ m.is_owner ? 'хозяин' : m.online ? 'в сети' : 'не в сети' }}</span>
              <button v-if="isOwner && !m.is_owner" class="gm-lobby-kick" type="button" :disabled="game.busy" aria-label="Выгнать" data-testid="room-kick" @click="games.kick(m.user.id)">✕</button>
            </li>
            <li v-for="n in emptySlots" :key="`e${n}`" class="gm-lobby-card empty" aria-hidden="true"><span class="gm-lobby-plus">+</span></li>
          </ul>
          <p v-if="game.error" class="acc-alert acc-alert-error" role="alert" data-testid="room-error">{{ game.error }}</p>
          <div class="gm-lobby-actions">
            <button v-if="isOwner" class="acc-btn acc-btn-primary" type="button" :disabled="game.busy || onlineCount < 2" data-testid="room-start" @click="start">Старт</button>
            <button class="acc-btn acc-btn-sm" type="button" data-testid="room-copy" @click="copyLink">Скопировать ссылку</button>
            <button v-if="isOwner" class="acc-btn acc-btn-sm" type="button" :aria-expanded="inviteOpen ? 'true' : 'false'" data-testid="room-invite-toggle" @click="toggleInvite">Позвать друзей</button>
            <button v-if="isOwner" class="acc-btn acc-btn-danger acc-btn-sm" type="button" :disabled="game.busy" data-testid="room-close" @click="closeGame">Закрыть игру</button>
            <button v-else class="acc-btn acc-btn-sm" type="button" :disabled="game.busy" data-testid="room-leave" @click="leave">Выйти</button>
          </div>
          <p v-if="isOwner && onlineCount < 2" class="gm-note">Для старта нужно минимум двое на связи.</p>
          <p v-else-if="!isOwner" class="gm-note">Ждём, когда хозяин начнёт игру.</p>
          <div v-if="inviteOpen && isOwner" class="room-invite gm-invite-panel" data-testid="room-invite-panel">
            <p v-if="!friends" class="gm-note">Загрузка…</p>
            <p v-else-if="!friends.length" class="gm-note">Друзей пока нет — добавь их на странице «Друзья».</p>
            <ul v-else class="user-list">
              <UserRow v-for="f in friends" :key="f.id" :user="f" :sub="inGame(f.id) ? 'уже в игре' : invited.has(f.id) ? 'приглашение отправлено' : ''">
                <button class="acc-btn acc-btn-primary acc-btn-sm" type="button" :disabled="game.busy || inGame(f.id)" data-testid="room-invite-friend" @click="invite(f.id)">{{ invited.has(f.id) ? 'Ещё раз' : 'Позвать' }}</button>
              </UserRow>
            </ul>
          </div>
        </template>

        <!-- Идёт игра -->
        <template v-else-if="view.phase !== 'finished'">
          <div class="gm-round-head">
            <h1 class="gm-title" data-testid="round-title">Раунд {{ view.cur_round + 1 }} из {{ view.rounds }}</h1>
            <ol class="gm-segments" aria-hidden="true">
              <li v-for="i in view.rounds" :key="i" :class="{ done: i - 1 < view.cur_round || (i - 1 === view.cur_round && view.phase === 'reveal'), now: i - 1 === view.cur_round }"></li>
            </ol>
          </div>

          <p v-if="!game.soundOn" class="gm-note" data-testid="sound-off">
            Звук выключен.
            <button class="acc-link" type="button" data-testid="sound-on" @click="games.enableSound()">Включить звук</button>
          </p>

          <div class="gm-room-grid">
            <section class="gm-stage" data-testid="game-stage" :data-phase="view.phase">
              <template v-if="view.phase === 'countdown'">
                <p class="gm-muted gm-ready" data-testid="game-ready">Приготовься — звук загружается</p>
                <p class="gm-count" data-testid="game-countdown">{{ countdown }}</p>
              </template>
              <template v-else-if="view.phase === 'playing'">
                <div class="gm-orb" :class="{ on: sounding }" aria-hidden="true"><span class="gm-wave"><i></i><i></i><i></i><i></i><i></i></span></div>
                <StepBar :step="step" :playing="sounding" :play-key="step" />
                <p class="gm-timer" data-testid="game-timer">{{ secondsLeft }} с</p>
                <p v-if="game.audio === 'loading'" class="gm-note">Загружаем звук…</p>
                <p v-else-if="game.audio === 'error'" class="gm-note bad" role="alert" data-testid="game-audio-error">Звук не загрузился. Можно ответить, если знаешь трек.</p>
                <p v-if="view.me.solved" class="gm-verdict ok" data-testid="game-verdict">Верно! {{ lastPoints !== null ? `+${lastPoints}` : '' }} Ждём остальных.</p>
                <template v-else>
                  <p v-if="view.me.wrong >= MAX_WRONG" class="gm-verdict bad" data-testid="game-verdict">Попытки в этом раунде закончились.</p>
                  <p v-else-if="locked" class="gm-verdict bad" data-testid="game-verdict">Неверно. Подожди пару секунд.</p>
                  <p v-else-if="view.me.wrong > 0" class="gm-verdict bad" data-testid="game-verdict">Неверно. Осталось попыток: {{ MAX_WRONG - view.me.wrong }}.</p>
                  <GuessInput :disabled="locked || view.me.wrong >= MAX_WRONG || game.busy" @guess="answer" />
                  <p v-if="game.error" class="gm-note" role="alert" data-testid="game-error">{{ game.error }}</p>
                </template>
              </template>
              <section v-else-if="view.phase === 'reveal'" class="gm-result" data-testid="game-reveal">
                <div class="gm-result-track">
                  <img v-if="revealed.cover" class="gm-result-cover" :src="revealed.cover" :srcset="coverSrcset(revealed.cover)" sizes="96px" alt="" width="96" height="96">
                  <div>
                    <p class="gm-result-title" data-testid="game-answer">{{ revealed.title }}</p>
                    <p class="gm-result-sub">{{ revealed.releaseTitle }}</p>
                  </div>
                </div>
                <ol class="gm-round-table" aria-label="Очки за раунд">
                  <li v-for="a in lastRoundAnswers" :key="a.user_id"><span>{{ nickOf(a.user_id) }}</span><span class="gm-plus">+{{ a.points }}</span></li>
                  <li v-if="!lastRoundAnswers.length" class="gm-muted">Никто не угадал</li>
                </ol>
              </section>
              <AnswerProgress v-if="view.phase === 'playing'" :members="activeMembers" />
            </section>

            <div class="gm-side">
              <Scoreboard :members="view.members" :me="myId" :show-done="view.phase === 'playing'" />
              <div class="gm-side-actions">
                <button v-if="isOwner" class="acc-btn acc-btn-danger acc-btn-sm" type="button" :disabled="game.busy" data-testid="room-close" @click="closeGame">Закрыть игру</button>
                <button class="acc-btn acc-btn-sm" type="button" :disabled="game.busy" data-testid="room-leave" @click="leave">Выйти из игры</button>
              </div>
            </div>
          </div>
        </template>

        <!-- Итоги -->
        <template v-else>
          <h1 class="gm-title" data-testid="results-title">Итоги игры</h1>
          <Scoreboard :members="view.members" :me="myId" :final="true" />
          <details class="gm-tracks">
            <summary>Треки игры</summary>
            <ol class="gm-history">
              <li v-for="h in view.history" :key="h.round" data-testid="history-item">
                <span class="gm-history-title">{{ trackInfo(h.track_id).title }}</span>
                <span class="gm-muted">{{ h.answers.length ? `угадали: ${h.answers.map((a) => nickOf(a.user_id)).join(', ')}` : 'никто не угадал' }}</span>
              </li>
            </ol>
          </details>
          <p v-if="game.error" class="acc-alert acc-alert-error" role="alert">{{ game.error }}</p>
          <div class="gm-result-actions">
            <button class="acc-btn acc-btn-primary" type="button" :disabled="game.busy" data-testid="results-again" @click="again">{{ view.rematch ? 'Войти в новую игру' : 'Сыграть ещё раз' }}</button>
            <button class="acc-btn" type="button" data-testid="results-share" @click="shareResults">Поделиться итогами</button>
            <button class="acc-btn" type="button" :disabled="game.busy" data-testid="results-leave" @click="leaveToGame">Выйти</button>
          </div>
          <p v-if="view.rematch" class="gm-note" data-testid="results-rematch-note">Кто-то из игроков уже создал новую игру.</p>
        </template>
      </template>
    </div>
    <GameIntro :open="introOpen" competitive @close="closeIntro" />
  </div>
</template>

<script setup lang="ts">
// Страница соревнования #/game/room/<id>: сбор игроков, раунды, итоги.
// Все названия и ники выводятся интерполяцией — с экранированием.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { coverSrcset } from '@/utils/cover'
import { api, errorText, type Profile } from '../social/api'
import { showNotice } from '../social/notice'
import { trackInfo } from '../social/tracks'
import { session } from '../session'
import { room } from '../rooms'
import { game, games, gameLink, pauseMainPlayer } from '../game'
import { gameApi, type GameInfo } from '../game/api'
import { rankRows, placeOf } from '../game/scoring'
import { MAX_PLAYERS, MAX_WRONG, STEP_LENGTHS_MS, STEP_OFFSETS_MS, stepAt } from '../game/steps'
import { siteRoot } from '@/utils/share'
import { releases } from '@/config'
import NickWithTag from '../components/NickWithTag.vue'
import UserRow from '../components/UserRow.vue'
import GuessInput from '../components/GuessInput.vue'
import StepBar from '../components/StepBar.vue'
import Scoreboard from '../components/GameScoreboard.vue'
import AnswerProgress from '../components/AnswerProgress.vue'
import GameIntro from '../components/GameIntro.vue'
import UserAvatar from '../components/UserAvatar.vue'
import { introSeen, markIntroSeen } from '../game/intro'

const route = useRoute()
const router = useRouter()
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const id = computed(() => String(route.params.id ?? ''))

const loading = ref(true)
const info = ref<GameInfo | null>(null)
const inviteOpen = ref(false)
const introOpen = ref(!introSeen())
const coverOf = (cid: string) => releases[cid]?.cover ?? null
function closeIntro() {
  introOpen.value = false
  markIntroSeen()
}
const friends = ref<Profile[] | null>(null)
const invited = ref(new Set<string>())
const tick = ref(0)
let ticker: ReturnType<typeof setInterval> | null = null

const view = computed(() => (game.view && game.view.id === id.value ? game.view : null))
const myId = computed(() => session.user?.id ?? '')
const isOwner = computed(() => !!view.value && view.value.owner_id === myId.value)
const activeMembers = computed(() => view.value?.members.filter((m) => m.active) ?? [])
const onlineCount = computed(() => activeMembers.value.filter((m) => m.online).length)
const sourceText = computed(() => {
  const s = view.value?.source
  if (s?.kind === 'release') return `релиз «${releases[s.releaseId]?.title ?? s.releaseId}»`
  return s?.kind === 'favorites' ? 'избранное хозяина' : 'весь каталог'
})

const serverNow = computed(() => (tick.value, games.serverNow()))
const countdown = computed(() => Math.min(3, Math.max(1, Math.ceil(((view.value?.play_start ?? 0) - serverNow.value) / 1000))))
const step = computed(() => (view.value?.play_start ? stepAt(serverNow.value - view.value.play_start) : 0))
const secondsLeft = computed(() => Math.max(0, Math.ceil(((view.value?.round_end ?? 0) - serverNow.value) / 1000)))
const locked = computed(() => !!view.value?.me.locked_until && serverNow.value < view.value.me.locked_until)
// Идёт ли сейчас отрезок (для столбиков и шкалы): с начала отрезка и на его длину.
const sounding = computed(() => {
  const v = view.value
  if (!v?.play_start || v.phase !== 'playing' || !game.soundOn || game.audio !== 'ready') return false
  const into = serverNow.value - v.play_start - STEP_OFFSETS_MS[step.value]
  return into >= 0 && into < STEP_LENGTHS_MS[step.value]
})
// Всегда не меньше четырёх карточек: ряд ровный и по центру.
const emptySlots = computed(() => Math.max(0, Math.min(4, MAX_PLAYERS) - activeMembers.value.length))
const revealed = computed(() => trackInfo(view.value?.track_id ?? ''))
const lastRoundAnswers = computed(() => view.value?.history.find((h) => h.round === view.value?.cur_round)?.answers ?? [])
const lastPoints = computed(() => (game.lastAnswer?.correct ? game.lastAnswer.points : null))

const nickOf = (userId: string) => view.value?.members.find((m) => m.user.id === userId)?.user.nick ?? '—'
const inGame = (userId: string) => activeMembers.value.some((m) => m.user.id === userId)

async function load() {
  loading.value = true
  info.value = null
  try {
    if (!UUID.test(id.value)) return
    if (game.view?.id === id.value) return
    info.value = await gameApi.info(id.value)
  } catch {
    info.value = null
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  void load()
  ticker = setInterval(() => tick.value++, 100)
})
onBeforeUnmount(() => {
  if (ticker) clearInterval(ticker)
})
watch(id, load)
// Идёт раунд — музыка сайта на паузе.
watch(() => view.value?.phase, (p) => {
  if (p === 'countdown' || p === 'playing') pauseMainPlayer()
})

async function join() {
  await games.enableSound()
  await games.open(id.value)
}
async function start() {
  if (!view.value) return
  await games.start(view.value.source)
}
async function answer(trackId: string) {
  await games.answer(trackId)
}
async function again() {
  const nid = await games.rematch()
  if (nid) void router.push({ name: 'game-room', params: { id: nid } })
}
async function leave() {
  await games.leave()
  void router.push({ name: 'game' })
}
const leaveToGame = leave
async function closeGame() {
  await games.close()
  void router.push({ name: 'game' })
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(gameLink(id.value, (gid) => router.resolve({ name: 'game-room', params: { id: gid } }).href))
    showNotice('Ссылка скопирована')
  } catch {
    showNotice('Не удалось скопировать ссылку', true)
  }
}
async function toggleInvite() {
  inviteOpen.value = !inviteOpen.value
  if (inviteOpen.value && !friends.value) {
    try {
      friends.value = (await api.friendsList()).friends
    } catch (e) {
      showNotice(errorText(e), true)
      friends.value = []
    }
  }
}
async function invite(userId: string) {
  if (await games.invite(userId)) invited.value = new Set([...invited.value, userId])
  else if (game.error) showNotice(game.error, true)
}

async function shareResults() {
  const v = view.value
  if (!v) return
  const rows = rankRows(v.members.map((m) => ({ userId: m.user.id, points: m.points, solved: m.solved, stepSum: m.step_sum })))
  const lines = rows.slice(0, 5).map((r, i) => `${placeOf(rows, i)}. ${nickOf(r.userId)} — ${r.points}`)
  const text = `Угадай трек · соревнование (${v.rounds} раундов)\n${lines.join('\n')}\n${siteRoot()}#/game`
  try {
    await navigator.clipboard.writeText(text)
    showNotice('Итоги скопированы')
  } catch {
    showNotice('Не удалось скопировать', true)
  }
}

// Закрыли игру или выгнали — возвращаемся к списку.
watch(() => game.status, (s) => {
  if (s === 'closed') info.value = null
})
</script>
