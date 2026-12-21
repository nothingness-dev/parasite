const ICONS = {
  clock: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M5 1h6v1h2v2h1v1h1v6h-1v1h-1v2h-2v1H5v-1H3v-2H2v-1H1V5h1V4h1V2h2ZM5 3v1H4v1H3v6h1v1h1v1h6v-1h1v-1h1V5h-1V4h-1V3ZM7 4h2v4h2v2H7Z"/></svg>`,
  planet: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M6 2H10V3H12V5H15V8H13V10H12V12H10V14H5V12H3V11H1V8H3V5H4V3H6ZM6 5H5V8H8V7H10V6H11V5H9V4H6ZM6 11H9V10H10V9H8V10H6Z"/></svg>`,
  lab: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M5 1h6v2h-1v4h1v2h2v2h1v4H2v-4h1V9h2V7h1V3H5ZM7 3v5H6v2h4V8H9V3ZM4 12v1h8v-1Z"/></svg>`,
  reactor: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M4 1h8v2h2v10h-2v2H4v-2H2V3h2ZM5 3v10h6V3ZM8 4h2v2H9v1h1v2H9v2H8v1H6v-2h1V9H6V7h1V5h1Z"/></svg>`,
  security: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M1 2h14v10H9v1h3v2H4v-2h3v-1H1ZM3 4v6h10V4ZM4 5h4v2H6v2H4Z"/></svg>`,
  storage: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M2 2h12v12H2ZM4 4v2h8V4ZM4 8v4h8V8H9v2H7V8Z"/></svg>`,
  medbay: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M5 1h6v4h4v6h-4v4H5v-4H1V5h4ZM7 3v4H3v2h4v4h2V9h4V7H9V3Z"/></svg>`,
  comms: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M1 6h2v2h2v2h5V8h2V6h2v4h-2v2H9v1h3v2H4v-2h3v-1H4v-1H2V9H1ZM6 1h4v4H8v3H6Z"/></svg>`,
  human: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M4 1h8v2h2v8h-2v2h-2v2H6v-2H4v-2H2V3h2ZM4 5v4h8V5ZM5 6h4v1H5Z"/></svg>`,
  parasite: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M2 1h2v2h2v2h4V3h2V1h2v7h-2v2h2v4h-2v-2h-2v3H6v-3H4v2H2v-4h2V8H2ZM5 6v3h2V6ZM9 6v3h2V6Z"/></svg>`,
  report: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M2 1h8v2h5v7h-5V9H4v6H2ZM4 3v4h6v1h3V5H9V3Z"/></svg>`,
  bell: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M7 1h2v1h3v2h1v5h2v3H1V9h2V4h1V2h3ZM6 4v1H5v5h6V5h-1V4ZM6 13h4v2H6Z"/></svg>`,
  sabotage: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M6 0h4v3h2V2h2v3h-1v2h2v3h-3v2h2v2h-4v2H6v-2H2v-2h2v-2H1V7h2V5H2V2h2v1h2ZM6 6v4h4V6Z"/></svg>`,
  vent: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M1 2h14v12H1ZM3 4v8h10V4ZM4 5h8v2H4ZM4 9h8v2H4Z"/></svg>`,
  wrench: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M10 1h3v2h-2v2h2V4h2v4h-2v1H9v2H7v2H5v2H1v-4h2V9h2V7h2V3h3Z"/></svg>`,
  camera: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M1 3h10v3h2V4h2v8h-2v-2h-2v3H1ZM3 5v6h6V5Z"/></svg>`,
  clean: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M3 4h10v2h-1v9H4V6H3ZM6 6v7h1V6ZM9 6v7h1V6ZM6 1h4v1h4v1H2V2h4Z"/></svg>`,
  protect: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M6 1h4v1h4v8h-2v2h-2v2H9v1H7v-1H6v-2H4v-2H2V2h4ZM4 4v5h2v2h1v1h2v-1h1V9h2V4Z"/></svg>`,
  inspect: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M4 1h5v1h2v2h1v5h-1v1h1v1h2v2h1v2h-3v-2h-2v-2H9v1H4v-1H2V9H1V4h1V2h2ZM4 3v1H3v5h1v1h5V9h1V4H9V3Z"/></svg>`,
  tasks: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M5 1h6v1h3v13H2V2h3ZM4 4v9h8V4h-2v1H6V4ZM5 7h6v2H5ZM5 10h4v2H5Z"/></svg>`,
  lock: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M5 1h6v2h1v4h2v8H2V7h2V3h1ZM6 3v4h4V3ZM7 9v4h2V9Z"/></svg>`,
  skull: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M4 1h8v1h2v2h1v6h-2v2h-2v3H5v-3H3v-2H1V4h1V2h2ZM4 6v3h3V6ZM9 6v3h3V6ZM7 11v2h2v-2Z"/></svg>`,
  radioactive: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M2 3h4v2h1v2H1V5h1ZM10 3h4v2h1v2H9V5h1ZM7 7h2v2H7ZM6 10h4v2h2v2H4v-2h2Z"/></svg>`,
  star: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M7 1h2v2h1v2h5v2h-1v1h-2v2h-1v2h1v3h-2v-1H9v-1H7v1H6v1H4v-3h1v-2H4V8H2V7H1V5h5V3h1Z"/></svg>`,
  check: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M1 7h3v2h2v1h1V8h2V6h2V4h2V2h2v4h-2v2h-2v2H9v2H7v2H5v-2H3v-2H1Z"/></svg>`,
  cross: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M2 2h3v2h2v2h2V4h2V2h3v3h-2v2h-2v2h2v2h2v3h-3v-2H9v-2H7v2H5v2H2v-3h2V9h2V7H4V5H2Z"/></svg>`,
  skip: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M2 2h2v2h2v2h2v1h2v2H8v1H6v2H4v2H2ZM11 2h3v12h-3Z"/></svg>`,
  tie: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M2 4h12v3H2ZM2 9h12v3H2Z"/></svg>`,
  gamepad: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M3 3h10v2h1v3h1v5h-3v-2H4v2H1V8h1V5h1ZM4 5v2H3v1h1v2h1V8h2V7H5V5ZM9 7v2h2V7ZM11 5v2h2V5Z"/></svg>`,
  ballot: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M5 1h6v5h2v2h2v7H1V8h2V6h2ZM7 3v5h2V3ZM3 10v3h10v-3Z"/></svg>`,
  copy: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M5 1h10v10h-3V4H5ZM1 5h10v10H1ZM3 7v6h6V7Z"/></svg>`,
  backspace: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M5 3h10v10H5v-1H3v-2H1V6h2V4h2ZM6 5v2h2v2H6v2h2V9h2v2h2V9h-2V7h2V5h-2v2H8V5Z"/></svg>`,
  warning: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor"><path fill-rule="evenodd" d="M6 1h4v3h1v2h1v2h1v2h1v2h1v3H1v-3h1v-2h1V8h1V6h1V4h1ZM7 5v5h2V5ZM7 11v2h2v-2Z"/></svg>`,
};

function icon(name, size = 16) {
  const svg = ICONS[name];
  if (!svg) return '';
  return svg.replace('<svg', `<svg class="ui-icon" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet" focusable="false"`);
}
