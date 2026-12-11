<template>
  <ModalFrame :open="open" label="Как играть" testid="game-intro" @close="emit('close')">
    <div class="gm-intro">
      <p class="acc-title" style="font-size: 1.25rem;">Как играть</p>
      <ol class="gm-intro-list">
        <li><b>Слушай.</b> Нажми на большую кнопку: сначала звучит всего полсекунды трека.</li>
        <li><b>Угадывай.</b> Начни вводить название и выбери трек из списка. Не знаешь — жми «Пропустить».</li>
        <li><b>Получай больше.</b> Каждая попытка даёт отрезок длиннее: 0,5 → 1 → 2 → 4 → 8 → 15 секунд. Всего шесть попыток.</li>
      </ol>
      <p v-if="competitive" class="gm-intro-extra">
        В соревновании все слышат одно и то же. Чем раньше и быстрее ответ, тем больше очков, а ошибки их отнимают. Побеждает тот, кто набрал больше всех.
      </p>
      <div class="acc-actions" style="justify-content: flex-end; margin-top: 1rem;">
        <button class="acc-btn acc-btn-primary" type="button" data-testid="game-intro-ok" @click="emit('close')">Понятно</button>
      </div>
    </div>
  </ModalFrame>
</template>

<script setup lang="ts">
// Короткие правила: при первом запуске и по кнопке «?».
import ModalFrame from './ModalFrame.vue'

defineProps<{ open: boolean; competitive?: boolean }>()
const emit = defineEmits<{ close: [] }>()
</script>
