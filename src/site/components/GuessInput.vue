<template>
  <div class="gm-guess">
    <div class="gm-input-wrap">
      <input
        v-model="query"
        class="gm-input"
        type="text"
        role="combobox"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        :placeholder="placeholder"
        :disabled="disabled"
        :aria-expanded="open && results.length > 0 ? 'true' : 'false'"
        aria-controls="gm-options"
        aria-label="Название трека"
        data-testid="game-input"
        @input="open = true; active = 0"
        @focus="open = true"
        @blur="open = false"
        @keydown.down.prevent="move(1)"
        @keydown.up.prevent="move(-1)"
        @keydown.enter.prevent="pickActive"
        @keydown.esc="open = false"
      >
      <button class="gm-help" type="button" :aria-expanded="helpOpen ? 'true' : 'false'" aria-label="Как отвечать" @click="helpOpen = !helpOpen">?</button>
    </div>
    <p v-if="helpOpen" class="gm-help-text" data-testid="game-help">Начни вводить название трека и выбери его из списка. Ответ засчитывается только по выбранному треку.</p>
    <ul v-if="open && results.length" id="gm-options" class="gm-options" role="listbox" data-testid="game-options">
      <li
        v-for="(t, i) in results"
        :key="t.trackId"
        role="option"
        :aria-selected="i === active ? 'true' : 'false'"
        :class="{ active: i === active }"
        data-testid="game-option"
        @mousedown.prevent="choose(t.trackId)"
      >
        <span class="gm-opt-title">{{ t.title }}</span>
        <span class="gm-opt-sub">{{ t.releaseTitle }}</span>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
// Поле ответа с подсказками из каталога. Выбор из списка — и есть ответ.
import { computed, ref } from 'vue'
import { releases } from '@/config'
import { searchTracks } from '../social/trackSearch'
import { catalogTrackIds } from '../game/daily'

const props = withDefaults(defineProps<{ disabled?: boolean; placeholder?: string; exclude?: readonly string[] }>(), {
  disabled: false,
  placeholder: 'Название трека…',
  exclude: () => []
})
const emit = defineEmits<{ guess: [trackId: string] }>()

const query = ref('')
const open = ref(false)
const active = ref(0)
const helpOpen = ref(false)
const playable = new Set(catalogTrackIds(releases))

const results = computed(() => {
  if (!query.value.trim()) return []
  return searchTracks(query.value, 60)
    .filter((t) => t.available && playable.has(t.trackId) && !props.exclude.includes(t.trackId))
    .slice(0, 8)
})

function move(d: number) {
  open.value = true
  const n = results.value.length
  if (n) active.value = (active.value + d + n) % n
}
function choose(id: string) {
  if (props.disabled) return
  query.value = ''
  open.value = false
  active.value = 0
  emit('guess', id)
}
function pickActive() {
  const t = results.value[active.value]
  if (t) choose(t.trackId)
}
</script>
