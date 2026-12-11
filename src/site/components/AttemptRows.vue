<template>
  <ol class="gm-rows" aria-label="Попытки" data-testid="game-rows">
    <li
      v-for="(label, i) in labels"
      :key="i"
      class="gm-row"
      :class="[rowKind(i), { current: i === current && !finished }]"
      :data-kind="rowKind(i)"
      data-testid="game-row"
    >
      <span class="gm-row-step">{{ label }}</span>
      <span class="gm-row-text">{{ rowText(i) }}</span>
    </li>
  </ol>
</template>

<script setup lang="ts">
// Шесть строк попыток: пусто, пропуск, неверный ответ (с названием) или верный.
import { computed } from 'vue'
import { trackInfo } from '../social/tracks'
import { STEP_LENGTHS_MS, stepLabel } from '../game/steps'
import type { Attempt } from '../game/soloGame'

const props = defineProps<{ attempts: readonly Attempt[]; current: number; finished?: boolean }>()
const labels = computed(() => STEP_LENGTHS_MS.map((_, i) => stepLabel(i)))

const rowKind = (i: number): string => props.attempts[i]?.kind ?? 'empty'
function rowText(i: number): string {
  const a = props.attempts[i]
  if (!a) return ''
  if (a.kind === 'skip') return 'Пропущено'
  return `${a.kind === 'right' ? '✓' : '✕'} ${trackInfo(a.guessId).title}`
}
</script>
