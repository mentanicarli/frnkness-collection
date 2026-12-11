<template>
  <section class="gm-board" :aria-label="final ? 'Итоговая таблица' : 'Таблица'" data-testid="scoreboard">
    <ol v-if="final && podium.length" class="gm-podium" aria-label="Пьедестал" data-testid="podium">
      <li v-for="p in podium" :key="p.row.userId" class="gm-podium-slot" :class="[`p${p.place}`, { me: p.row.userId === me }]" data-testid="podium-slot">
        <UserAvatar :avatar="p.row.avatar" :nick="p.row.nick" :user-id="p.row.userId" :size="p.place === 1 ? 4.5 : 3.5" :cover-of="coverOf" />
        <span class="gm-podium-nick">{{ p.row.nick }}</span>
        <span class="gm-podium-points">{{ p.row.points }}</span>
        <span class="gm-podium-step"><b>{{ p.place }}</b></span>
      </li>
    </ol>
    <ol class="gm-board-list">
      <li v-for="r in listRows" :key="r.userId" class="gm-board-row" :class="{ me: r.userId === me, left: !r.active }" data-testid="scoreboard-row">
        <span class="gm-board-place">{{ place(r.index) }}</span>
        <UserAvatar :avatar="r.avatar" :nick="r.nick" :user-id="r.userId" :size="2" :cover-of="coverOf" />
        <span class="gm-board-nick">{{ r.nick }}<small v-if="!r.active"> · вышел(ла)</small></span>
        <span v-if="showDone && r.done" class="gm-board-done" title="Ответил(а) верно" aria-label="Ответил верно">✓</span>
        <span class="gm-board-solved" :title="`Угадано: ${r.solved}`">{{ r.solved }}</span>
        <span class="gm-board-points" data-testid="scoreboard-points">{{ r.points }}</span>
      </li>
    </ol>
  </section>
</template>

<script setup lang="ts">
// Таблица игроков: по очкам; при равенстве — больше угадано, затем быстрее.
// В итогах первая тройка стоит на пьедестале, остальные — списком ниже; в
// списке остаются и все трое, чтобы таблица была полной (и тест «таблица» видел всех).
import { computed } from 'vue'
import { releases } from '@/config'
import type { GameMember } from '../game/api'
import { placeOf, rankRows } from '../game/scoring'
import UserAvatar from './UserAvatar.vue'

const props = defineProps<{ members: readonly GameMember[]; me: string; showDone?: boolean; final?: boolean }>()
const coverOf = (id: string) => releases[id]?.cover ?? null

const rows = computed(() =>
  rankRows(
    props.members.map((m) => ({ userId: m.user.id, nick: m.user.nick, avatar: m.user.avatar, active: m.active, done: m.done, points: m.points, solved: m.solved, stepSum: m.step_sum }))
  )
)
const place = (i: number) => placeOf(rows.value, i)
const listRows = computed(() => rows.value.map((r, index) => ({ ...r, index })))
// Пьедестал: порядок «2 · 1 · 3», как на настоящем.
const podium = computed(() => {
  const top = rows.value.slice(0, 3).map((row, i) => ({ row, place: placeOf(rows.value, i) }))
  if (top.length < 2) return []
  const [first, second, third] = top
  return [second, first, third].filter(Boolean)
})
</script>
