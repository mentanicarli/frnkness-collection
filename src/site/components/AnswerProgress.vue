<template>
  <div class="gm-answers" data-testid="answer-progress">
    <ul class="gm-answers-list" aria-label="Кто уже ответил">
      <li v-for="m in members" :key="m.user.id" class="gm-answer-chip" :class="{ done: m.done, off: !m.online }" :title="m.user.nick + (m.done ? ' — ответил(а)' : '')" data-testid="answer-chip" :data-done="m.done ? '1' : '0'">
        <UserAvatar :avatar="m.user.avatar" :nick="m.user.nick" :user-id="m.user.id" :size="2.25" :cover-of="coverOf" />
        <span v-if="m.done" class="gm-answer-tick" aria-hidden="true">✓</span>
      </li>
    </ul>
    <p class="gm-answers-text">Ответили: {{ doneCount }} из {{ members.length }}</p>
    <div class="gm-answers-bar" aria-hidden="true"><span :style="{ width: `${members.length ? (doneCount / members.length) * 100 : 0}%` }"></span></div>
  </div>
</template>

<script setup lang="ts">
// Кто уже угадал в этом раунде: аватары с галочкой и полоска «ответили N из M».
import { computed } from 'vue'
import { releases } from '@/config'
import type { GameMember } from '../game/api'
import UserAvatar from './UserAvatar.vue'

const props = defineProps<{ members: readonly GameMember[] }>()
const coverOf = (id: string) => releases[id]?.cover ?? null
const doneCount = computed(() => props.members.filter((m) => m.done).length)
</script>
