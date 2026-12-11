<template>
  <div class="gm-bar" role="img" :aria-label="`Отрезок ${stepLabel(step)}`" data-testid="game-bar">
    <div class="gm-bar-open" :style="{ width: `${pos(step)}%` }"></div>
    <div v-if="playing" :key="playKey" class="gm-bar-play" :style="{ '--gm-len': `${lengthMs}ms`, '--gm-w': `${pos(step)}%` }"></div>
    <span v-for="(_, i) in STEP_LENGTHS_MS" :key="i" class="gm-bar-tick" :class="{ on: i <= step }" :style="{ left: `${pos(i)}%` }"></span>
  </div>
  <div class="gm-bar-labels" aria-hidden="true">
    <span>0 с</span>
    <span>{{ stepLabel(step) }}</span>
  </div>
</template>

<script setup lang="ts">
// Шкала отрезков: деления на 0,5 · 1 · 2 · 4 · 8 · 15 секундах, открытая часть
// закрашена, во время звука по ней бежит полоска.  Деления расставлены по корню
// от длины, иначе ранние отрезки слиплись бы.
import { STEP_LENGTHS_MS, stepLabel } from '../game/steps'

defineProps<{ step: number; playing?: boolean; playKey?: number; lengthMs?: number }>()

const MAX = STEP_LENGTHS_MS[STEP_LENGTHS_MS.length - 1]
const pos = (i: number) => Math.round(Math.sqrt(STEP_LENGTHS_MS[Math.max(0, Math.min(i, STEP_LENGTHS_MS.length - 1))] / MAX) * 1000) / 10
</script>
