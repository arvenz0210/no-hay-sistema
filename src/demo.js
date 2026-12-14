import { createStudio } from './scene.js'

const paper = document.querySelector('#paper')
const reset = document.querySelector('#reset')
const cameraMode = document.querySelector('#camera-mode')
const status = document.querySelector('#status')

try {
  const demo = createStudio(paper)
  function setCameraMode(enabled) {
    demo.setTool(enabled ? 'orbit' : 'pull')
    cameraMode.setAttribute('aria-pressed', String(enabled))
  }
  setCameraMode(false)
  cameraMode.disabled = false
  reset.disabled = false
  status.hidden = true

  cameraMode.addEventListener('click', () => {
    setCameraMode(cameraMode.getAttribute('aria-pressed') === 'false')
    paper.querySelector('canvas').focus({ preventScroll: true })
  })
  reset.addEventListener('click', () => {
    demo.resetPaper()
    demo.resetView()
    setCameraMode(false)
    paper.querySelector('canvas').focus({ preventScroll: true })
  })
} catch (error) {
  console.error('Could not open the paper demo', error)
  paper.replaceChildren()
  paper.classList.add('fallback')
  status.textContent = 'Enable WebGL 2 to pull the paper.'
  reset.hidden = true
  cameraMode.hidden = true
}
