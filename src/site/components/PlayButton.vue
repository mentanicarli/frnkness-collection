<template>
  <button class="gm-play-btn" :class="{ playing }" type="button" :disabled="disabled" :aria-label="label" data-testid="game-play" @click="emit('play')">
    <span v-if="playing" class="gm-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
    <svg v-else width="34" height="34" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
  </button>
</template>

<script setup lang="ts">
// Главная кнопка игры: треугольник, а во время звука — бегущие столбики.
defineProps<{ playing?: boolean; disabled?: boolean; label: string }>()
const emit = defineEmits<{ play: [] }>()
</script>
