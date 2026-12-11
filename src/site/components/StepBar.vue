<template>
  <ol class="gm-steps" :aria-label="`Отрезок ${stepLabel(step)}`" data-testid="game-bar">
    <li v-for="(len, i) in STEP_LENGTHS_MS" :key="i" class="gm-seg" :class="{ done: i < step, now: i === step }" :data-step="i">
      <span class="gm-seg-bar"><span v-if="i === step && playing" :key="playKey" class="gm-seg-fill" :style="{ '--gm-len': `${len}ms` }"></span></span>
      <span class="gm-seg-label">{{ stepLabel(i) }}</span>
    </li>
  </ol>
</template>

<script setup lang="ts">
// Шесть равных сегментов — по одному на попытку. Пройденные закрашены,
// текущий подсвечен, во время звука он заполняется за длину отрезка.
import { STEP_LENGTHS_MS, stepLabel } from '../game/steps'

defineProps<{ step: number; playing?: boolean; playKey?: number; lengthMs?: number }>()
</script>
