import { icon } from './icons.js'
import { materials, views, lights, limits } from './settings.js'

function esc(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export const iconButton = (action, label, glyph, extra = '') =>
  '<button type="button" class="icon-button" data-action="' +
  action +
  '" aria-label="' +
  label +
  '" title="' +
  label +
  '" ' +
  extra +
  '>' +
  icon(glyph) +
  '</button>'

export function layout() {
  return `
  <header class="topbar">
    <div class="identity"><img src="/mark.svg" alt="" width="32" height="32"><span>Astra<span class="brand-light"> Studio</span></span></div>
    <div class="top-divider"></div>
    <div class="menu-anchor project-anchor">
      <button class="project-button" data-action="project" aria-expanded="false" aria-controls="project-menu"><span>No hay sistema</span>${icon('ChevronDown', 14)}</button>
      <div class="menu" id="project-menu" hidden>
        <button data-action="save-project">${icon('FileDown')}Save project file</button>
        <button data-action="open-project">${icon('FolderOpen')}Open project file</button>
      </div>
    </div>
    <div class="top-actions">
      <span class="saved"><i></i><span id="saved-status">Saved locally</span></span>
      <div class="top-divider history-divider"></div>
      <div class="history-tools">${iconButton('undo', 'Undo edit (⌘/Ctrl Z)', 'Undo2', 'disabled')}${iconButton('redo', 'Redo edit (⌘/Ctrl Shift Z)', 'Redo2', 'disabled')}</div>
      <div class="menu-anchor">
        <button class="export-button" data-action="export-menu" aria-expanded="false" aria-controls="export-menu">${icon('Download')}<span>Export</span>${icon('ChevronDown', 13)}</button>
        <div class="menu export-menu" id="export-menu" hidden>
          <div class="menu-title">Render image</div>
          <button data-action="png" data-size="2048">${icon('Image')}PNG image <small>2K</small></button>
          <button data-action="png" data-size="4096">${icon('Image')}PNG image <small>4K</small></button>
          <div class="menu-line"></div>
          <button data-action="glb">${icon('Box')}3D model <small>GLB</small></button>
          <button data-action="save-project">${icon('FileJson')}Editable project <small>JSON</small></button>
        </div>
      </div>
    </div>
  </header>
  <div class="workspace">
    <div class="workbench">
      <section class="viewport-panel panel" aria-label="Scene viewport">
        <div class="panel-heading">
          <h1>${icon('Box', 17)}Scene viewport</h1>
          <div class="viewport-actions">
            <div class="view-switch" role="group" aria-label="Viewport source">
              <button data-action="render" aria-pressed="true">${icon('Cuboid', 13)}3D view</button>
              <button data-action="reference" aria-pressed="false">${icon('Image', 13)}Reference</button>
            </div>
            <span class="action-rule"></span>${iconButton('expand', 'Expand viewport', 'Maximize')}
          </div>
        </div>
        <div class="stage" id="stage">
          <div id="canvas-host" aria-label="Interactive 3D model of the printed notice"></div>
          <div class="scene-load" id="scene-load"><span></span>Preparing materials…</div>
          <div class="photo" hidden><img src="/reference.png" alt="Original photograph of the NO HAY SISTEMA paper notice taped to a painted white door"></div>
          <div class="viewport-label" id="viewport-label"><i></i><span>Perspective</span></div>
          <div class="camera-tools" aria-label="Viewport tools">
            ${iconButton('orbit', 'Orbit (O)', 'Orbit', 'aria-pressed="false"')}
            ${iconButton('pan', 'Pan (H)', 'Hand', 'aria-pressed="false"')}
            <button type="button" class="paper-tool" data-action="paper" aria-label="Move paper (M)" title="Move, rotate, or lift the paper (M)" aria-pressed="false">${icon('Move', 14)}Paper</button>
            <button type="button" class="paper-tool" data-action="pull" aria-label="Pull paper (T)" title="Grab the paper and pull (T)" aria-pressed="true">${icon('Grab', 14)}Pull</button>
            <span class="tool-rule"></span>
            ${iconButton('out', 'Zoom out', 'Minus')}<output id="zoom">100%</output>${iconButton('in', 'Zoom in', 'Plus')}
            <span class="tool-rule"></span>${iconButton('fit', 'Fit composition (F)', 'Scan')}
          </div>
        </div>
      </section>
      <section class="camera-panel panel" aria-label="Camera views">
        <div class="gallery-heading"><h2>${icon('Camera', 16)}Camera views</h2><span class="gallery-caption">4 presets</span></div>
        <div class="gallery">${views.map(({ id, name }, i) => `<button class="camera-card" data-action="view" data-view="${id}" aria-pressed="${i === 0}"><span class="thumb"><img alt="" src="/views/${id}.webp"><span class="camera-number">0${i + 1}</span><span class="camera-selected">${icon('Check', 10)}</span></span><span class="camera-name">${name}</span></button>`).join('')}</div>
      </section>
    </div>
    <aside class="inspector panel" aria-label="Scene inspector">
      <div class="panel-heading inspector-heading"><h2>${icon('SlidersHorizontal', 17)}Inspector</h2></div>
      <div class="inspector-tabs" role="group" aria-label="Inspector section">
        ${[
          ['materials', 'Materials'],
          ['lighting', 'Lighting'],
          ['scene', 'Scene'],
        ]
          .map(
            ([id, label]) =>
              `<button data-action="tab" data-tab="${id}" aria-pressed="${id === 'materials'}">${label}</button>`
          )
          .join('')}
      </div>
      <div class="inspector-scroll" id="inspector"></div>
    </aside>
  </div>
  <footer class="statusbar">
    <span class="renderer" id="renderer-status"><i></i>Initializing</span><span class="foot-sep"></span><span id="canvas-size"></span>
    <div class="gestures"><span><b>Drag</b> to orbit</span><i></i><span><b>Scroll</b> to zoom</span><i></i><span><b>Double-click</b> to inspect</span></div>
    <div class="menu-anchor shortcuts-anchor">${iconButton('shortcuts', 'Keyboard shortcuts', 'Keyboard', 'aria-expanded="false" aria-controls="shortcuts-menu"')}
      <div class="menu shortcut-menu" id="shortcuts-menu" hidden><div class="menu-title">Keyboard shortcuts</div>
      ${[
        ['Orbit', 'O'],
        ['Pan', 'H'],
        ['Move paper', 'M'],
        ['Nudge paper', 'Arrow keys'],
        ['Pull paper', 'T'],
        ['Grip and pull', 'Space + arrows'],
        ['Fit composition', 'F'],
        ['Camera views', '1–4'],
        ['Undo', '⌘ / Ctrl Z'],
        ['Redo', '⌘ / Ctrl ⇧ Z'],
      ]
        .map(([l, k]) => `<div class="key-row"><span>${l}</span><kbd>${k}</kbd></div>`)
        .join('')}</div>
    </div>
  </footer>
  <div id="toast" class="toast" role="status" hidden></div>
  <input id="file-input" type="file" accept=".json,application/json" hidden>
  `
}

function slider(state, [key, label], max = 100, unit = '%', min = 0) {
  const value = state[key]
  return `<div class="control-row"><div class="control-name"><label for="control-${key}">${label}</label><output data-value="${key}" for="control-${key}">${value}${unit}</output></div>
    <input class="slider" id="control-${key}" data-key="${key}" type="range" min="${min}" max="${max}" data-unit="${unit}" step="1" value="${value}" style="--fill:${((value - min) / (max - min)) * 100}%" aria-valuetext="${value}${unit}"></div>`
}

function color(state, key, label) {
  return `<label class="color-row"><span>${label}</span><span class="color-value"><i style="background:${state[key]}"></i><span>${state[key].toUpperCase()}</span><input type="color" aria-label="${label}" data-key="${key}" value="${state[key]}"></span></label>`
}

function printText(state) {
  return `<section class="inspector-section type-section"><h3><label for="print-text">Printed text</label>${icon('FileText', 14)}</h3>
    <textarea rows="2" id="print-text" maxlength="240" data-key="text" spellcheck="false">${esc(state.text)}</textarea></section>`
}

function referenceBlock() {
  return `<div class="reference-block"><div class="eyebrow">Reference image</div><button class="ref-card" data-action="reference"><span class="ref-photo"></span><span class="ref-title">Original photograph<span>View reference ${icon('ArrowUpRight', 11)}</span></span>${icon('Image', 16)}</button></div>`
}

export function inspectorContent(tab, selected, state) {
  if (tab === 'materials') {
    const material = materials[selected]
    return `<section class="material-section"><div class="eyebrow">Surface material</div>
      <div class="material-picker">${Object.entries(materials)
        .map(
          ([id, { name }]) =>
            `<button data-action="material" data-material="${id}" aria-pressed="${id === selected}"><span class="sample"><img src="/materials/${id}.png" alt=""></span><span>${name}</span></button>`
        )
        .join('')}</div></section>
      <section class="inspector-section"><h3>${material.title}${iconButton('reset-material', 'Reset ' + material.name.toLowerCase() + ' properties', 'RotateCcw')}</h3>
      ${material.color ? color(state, material.color, material.colorLabel) : ''}${material.controls.map((control) => slider(state, control)).join('')}</section>
      ${printText(state)}${referenceBlock()}`
  }
  if (tab === 'lighting') {
    const active = Object.keys(lights).find((k) =>
      ['lightAngle', 'lightStrength', 'lightWarmth'].every((p) => state[p] === lights[k][p])
    )
    return `<section class="inspector-section light-section"><div class="eyebrow">Light setup</div>
      <label class="select-wrap">${icon('Sun', 15)}<select id="light-preset" aria-label="Light preset">${!active ? '<option value="custom">Custom light</option>' : ''}${Object.entries(
        lights
      )
        .map(
          ([k, l]) => `<option value="${k}" ${active === k ? 'selected' : ''}>${l.name}</option>`
        )
        .join('')}</select>${icon('ChevronDown', 14)}</label>
      </section><section class="inspector-section"><h3>Light properties${iconButton('reset-light', 'Reset lighting', 'RotateCcw')}</h3>
      ${slider(state, ['lightAngle', 'Direction'], 360, '°')}${slider(state, ['lightStrength', 'Intensity'])}${slider(state, ['lightWarmth', 'Warmth'])}${slider(state, ['shadowSoftness', 'Shadow softness'])}</section>${referenceBlock()}`
  }
  return `<section class="inspector-section"><h3>Paper placement${iconButton('reset-placement', 'Reset paper placement', 'RotateCcw')}</h3>
  ${[
    ['paperX', 'Horizontal', ' mm'],
    ['paperY', 'Vertical', ' mm'],
    ['paperRotation', 'Rotation', '°'],
  ]
    .map(([key, label, unit]) =>
      slider(state, [key, label], limits[key][1], unit, limits[key][0])
    )
    .join('')}</section>
  <section class="inspector-section"><h3>Paper tears</h3>${slider(state, ['tearResistance', 'Tear resistance'])}<div class="file-actions tear-actions"><button data-action="repair" ${state.tears.length ? '' : 'disabled'}>${icon('RotateCcw', 14)}Repair sheet</button></div></section>
  <section class="inspector-section scene-section"><div class="eyebrow">Scene layers</div>
  <div class="layer-list">${['tape', 'ink', 'paper', 'wall'].map((key) => `<button data-action="layer" data-layer="${key}" aria-pressed="${state.layers[key]}" aria-label="${state.layers[key] ? 'Hide' : 'Show'} ${materials[key].name.toLowerCase()} layer"><img src="/materials/${key}.png" alt=""><span>${materials[key].name}</span>${icon(state.layers[key] ? 'Eye' : 'EyeOff', 16)}</button>`).join('')}</div></section>
  <section class="inspector-section"><h3>Project file</h3><div class="file-actions"><button data-action="save-project">${icon('FileDown')}Save project</button><button data-action="open-project">${icon('FolderOpen')}Open project</button></div></section>${referenceBlock()}`
}
