<template>
  <section class="gm-board" :aria-label="final ? 'Итоговая таблица' : 'Таблица'" data-testid="scoreboard">
    <ol class="gm-board-list">
      <li v-for="(r, i) in rows" :key="r.userId" class="gm-board-row" :class="{ me: r.userId === me, left: !r.active, first: final && place(i) === 1 }" data-testid="scoreboard-row">
        <span class="gm-board-place">{{ place(i) }}</span>
        <UserAvatar :avatar="r.avatar" :nick="r.nick" :user-id="r.userId" :size="2" :cover-of="coverOf" />
        <span class="gm-board-nick">{{ r.nick }}<small v-if="!r.active"> · вышел(ла)</small></span>
        <span v-if="showDone && r.done" class="gm-board-done" title="Ответил(а) верно" aria-label="Ответил верно">✓</span>
        <span class="gm-board-solved">{{ r.solved }}</span>
        <span class="gm-board-points" data-testid="scoreboard-points">{{ r.points }}</span>
      </li>
    </ol>
  </section>
</template>

<script setup lang="ts">
// Таблица игроков: по очкам; при равенстве — больше угадано, затем быстрее.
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
</script>
