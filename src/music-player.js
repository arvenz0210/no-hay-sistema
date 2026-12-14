const video = document.querySelector('#music-video')
const play = document.querySelector('#play-music')
const mute = document.querySelector('#mute-music')
const volume = document.querySelector('#music-volume')
const disclosure = document.querySelector('#show-video')
const panel = document.querySelector('#music-panel')
const errorMessage = panel.querySelector('.media-error')
const preferenceKey = 'no-hay-sistema.sound.v1'
let level = 0.45,
  muted = false,
  waitingForGesture = true,
  mutedForAutoplay = false

try {
  const stored = JSON.parse(localStorage.getItem(preferenceKey))
  if (Number.isFinite(stored?.level) && stored.level > 0 && stored.level <= 1)
    level = stored.level
  muted = stored?.muted === true
} catch {
  // Playback also works when browser storage is unavailable.
}

function saveLevel() {
  try {
    localStorage.setItem(preferenceKey, JSON.stringify({ level, muted }))
  } catch {
    // Keep the preference for this visit.
  }
}

video.volume = 0.5
const nativeVolume = Math.abs(video.volume - 0.5) < 0.001
let context, gain
// Some mobile browsers reserve media-element volume for the hardware buttons.
// Apply the page's volume through a gain node on those devices.
function enableGain() {
  if (nativeVolume) return
  const Audio = window.AudioContext || window.webkitAudioContext
  if (!Audio) return
  if (!gain) {
    context = new Audio()
    gain = context.createGain()
    gain.gain.value = muted ? 0 : level
    context.createMediaElementSource(video).connect(gain).connect(context.destination)
  }
  if (context.state !== 'running') context.resume().catch(() => {})
}

function drawSound() {
  if (gain) gain.gain.setTargetAtTime(muted ? 0 : level, context.currentTime, 0.015)
  const silent = muted || mutedForAutoplay
  volume.value = silent ? 0 : Math.round(level * 100)
  volume.setAttribute('aria-valuetext', volume.value + '%')
  const label = silent ? 'Unmute music' : 'Mute music'
  mute.setAttribute('aria-label', label)
  mute.title = label
  mute.classList.toggle('muted', silent)
  mute.classList.toggle('prompt', mutedForAutoplay)
  mute.querySelector('.sound-prompt').hidden = !mutedForAutoplay
}

function applySound() {
  if (nativeVolume) video.volume = level
  video.muted = muted || mutedForAutoplay
  drawSound()
}

function showVideo(open) {
  const transferFocus = !open && panel.contains(document.activeElement)
  panel.hidden = !open
  disclosure.setAttribute('aria-expanded', String(open))
  const label = open ? 'Hide music video' : 'Show music video'
  disclosure.setAttribute('aria-label', label)
  disclosure.title = label
  if (transferFocus) disclosure.focus()
}

function syncPlayback() {
  const playing = !video.paused && !video.ended && !video.error
  const label = playing ? 'Pause music' : 'Play music'
  play.classList.toggle('playing', playing)
  play.querySelector('span').textContent = label
  play.setAttribute('aria-label', label)
  play.title = label
}

function playbackError() {
  waitingForGesture = false
  syncPlayback()
  errorMessage.hidden = false
  showVideo(true)
}

async function startTrack(allowMutedStart = false) {
  try {
    enableGain()
    if (video.error) video.load()
    await video.play()
  } catch (error) {
    if (error.name === 'NotAllowedError') {
      waitingForGesture = true
      if (allowMutedStart && !video.muted) {
        mutedForAutoplay = true
        applySound()
        await startTrack()
      }
    } else if (error.name !== 'AbortError') {
      playbackError()
    }
  }
}

function retryAutoplay() {
  if (context?.state === 'suspended') context.resume().catch(() => {})
  if (mutedForAutoplay && (!video.paused || waitingForGesture)) {
    mutedForAutoplay = false
    applySound()
    startTrack()
  } else if (waitingForGesture && video.paused) startTrack()
}

play.addEventListener('click', () => {
  waitingForGesture = false
  if (!video.paused && !video.ended) video.pause()
  else {
    mutedForAutoplay = false
    applySound()
    startTrack()
  }
})

mute.addEventListener('click', () => {
  muted = !(muted || mutedForAutoplay)
  mutedForAutoplay = false
  applySound()
  saveLevel()
  retryAutoplay()
})

volume.addEventListener('input', () => {
  mutedForAutoplay = false
  const next = volume.valueAsNumber / 100
  if (next > 0) level = next
  muted = next === 0
  applySound()
  saveLevel()
  retryAutoplay()
})

// Keep the toolbar in sync if the user changes sound in the native video controls.
video.addEventListener('volumechange', () => {
  const nextLevel = nativeVolume && video.volume > 0 ? video.volume : level
  if (!video.muted && mutedForAutoplay) {
    mutedForAutoplay = false
    drawSound()
  }
  const isMuted = (video.muted && !mutedForAutoplay) || (nativeVolume && video.volume === 0)
  if (nextLevel === level && isMuted === muted) return
  level = nextLevel
  muted = isMuted
  drawSound()
  saveLevel()
})

video.addEventListener('play', () => {
  waitingForGesture = false
  syncPlayback()
})
for (const event of ['pause', 'ended']) video.addEventListener(event, syncPlayback)
video.addEventListener('playing', () => {
  errorMessage.hidden = true
})
video.addEventListener('error', playbackError)
disclosure.addEventListener('click', () => {
  showVideo(panel.hidden)
  retryAutoplay()
})

function onGesture(event) {
  if (!event.isTrusted || event.target.closest('.music-control')) return
  if (event.type === 'pointerdown' && event.pointerType !== 'mouse') return
  if (navigator.userActivation?.isActive === false) return
  retryAutoplay()
}
document.addEventListener('pointerdown', onGesture, { capture: true, passive: true })
document.addEventListener('pointerup', onGesture, { capture: true, passive: true })
document.addEventListener('click', onGesture, { capture: true })
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !panel.hidden && !document.fullscreenElement) {
    showVideo(false)
  } else if (!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
    onGesture(event)
  }
})

applySound()
video.src = video.dataset.src
startTrack(true)
