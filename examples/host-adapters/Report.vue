<script setup>
import { onMounted, onUnmounted, ref } from "vue";
import { mountReport } from "./viewer.js";
defineProps({ renderer: { type: String, required: true } });
const frame = ref(null);
const failed = ref(false);
let dispose;
onMounted(() => {
  dispose = mountReport(frame.value, () => {
    failed.value = true;
  });
});
onUnmounted(() => dispose?.());
</script>

<template>
  <p v-if="failed" role="alert">Report unavailable. Check your access.</p>
  <iframe
    v-else
    ref="frame"
    :data-renderer="renderer"
    title="Revenue"
    referrerpolicy="no-referrer"
    width="100%"
    height="600"
  ></iframe>
</template>
