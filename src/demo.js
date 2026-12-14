import './music-player.js'
import { createStudio } from './scene.js'

const paper = document.querySelector('#paper')
const reset = document.querySelector('#reset')
const status = document.querySelector('#status')

try {
  const demo = createStudio(paper)
  demo.setTool('pull')
  reset.disabled = false
  status.hidden = true

  reset.addEventListener('click', () => {
    demo.resetPaper()
    paper.querySelector('canvas').focus({ preventScroll: true })
  })
} catch (error) {
  console.error('Could not open the paper demo', error)
  paper.replaceChildren()
  paper.classList.add('fallback')
  status.textContent = 'Enable WebGL 2 to pull the paper.'
  reset.hidden = true
}
