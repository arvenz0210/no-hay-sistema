import {
  Aperture,
  ArrowDownToLine,
  ArrowUpRight,
  Box,
  Camera,
  Check,
  ChevronDown,
  CircleCheck,
  Crosshair,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
  FileDown,
  FileJson,
  FileText,
  Focus,
  FolderOpen,
  Hand,
  Image,
  Layers3,
  Maximize,
  Minimize,
  Minus,
  MousePointer2,
  Move,
  Orbit,
  Plus,
  Redo2,
  RotateCcw,
  Scan,
  SlidersHorizontal,
  Grab,
  Sun,
  Undo2,
  X,
  Keyboard,
  Grid2X2,
  Cuboid,
} from 'lucide'

const icons = {
  Aperture,
  ArrowDownToLine,
  ArrowUpRight,
  Box,
  Camera,
  Check,
  ChevronDown,
  CircleCheck,
  Crosshair,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
  FileDown,
  FileJson,
  FileText,
  Focus,
  FolderOpen,
  Hand,
  Image,
  Layers3,
  Maximize,
  Minimize,
  Minus,
  MousePointer2,
  Move,
  Orbit,
  Plus,
  Redo2,
  RotateCcw,
  Scan,
  SlidersHorizontal,
  Grab,
  Sun,
  Undo2,
  X,
  Keyboard,
  Grid2X2,
  Cuboid,
}

export function icon(name, size = 16) {
  const nodes = icons[name]
    .map(([tag, attrs]) => {
      const attributes = Object.entries(attrs)
        .map(([key, value]) => key + '="' + value + '"')
        .join(' ')
      return '<' + tag + ' ' + attributes + '/>'
    })
    .join('')
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
    nodes +
    '</svg>'
  )
}
