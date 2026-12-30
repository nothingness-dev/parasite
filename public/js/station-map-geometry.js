window.StationMapGeometry = (() => {
  const rooms = ['Lab', 'Reactor', 'Security', 'Storage', 'MedBay', 'Communications'];
  const layouts = {
    station_core: {
      Security: { x: 50, y: 19 },
      Reactor: { x: 50, y: 81 },
      Lab: { x: 20, y: 34 },
      Communications: { x: 80, y: 34 },
      MedBay: { x: 20, y: 66 },
      Storage: { x: 80, y: 66 },
      links: 'spokes',
      hub: { x: 50, y: 50 },
    },
    outpost_ring: {
      Reactor: { x: 50, y: 19 },
      MedBay: { x: 50, y: 81 },
      Security: { x: 19, y: 35 },
      Lab: { x: 81, y: 35 },
      Storage: { x: 19, y: 65 },
      Communications: { x: 81, y: 65 },
      links: 'ring',
    },
  };
  // Symmetric hull paths kept as fallback/accessibility schematic silhouettes.
  const shells = {
    station_core: {
      hull: 'M50 10L85 28V72L50 90L15 72V28Z',
      seam: 'M50 15L80 31V69L50 85L20 69V31Z',
      plating: 'M41 41H59V59H41Z',
      ribs: 'M50 19V81M20 34L80 66M80 34L20 66',
    },
    outpost_ring: {
      hull: 'M50 12L86 30V70L50 88L14 70V30Z',
      seam: 'M50 19L81 35V65L50 81L19 65V35Z',
      well: 'M50 30L70 41V59L50 70L30 59V41Z',
      plating: 'M19 35L81 65',
      ribs: 'M50 19V30M50 70V81M19 35L30 41M81 35L70 41M19 65L30 59M81 65L70 59',
    },
  };
  const ringPairs = rooms.map((room, index) => {
    const next = rooms[(index + 1) % rooms.length];
    return index === rooms.length - 1 ? [next, room] : [room, next];
  });

  ringPairs.push(['Security', 'Communications']);

  function ringLink(a, b) {
    return ringPairs.some(([from, to]) => (from === a && to === b) || (from === b && to === a));
  }

  function isBridgeLink(a, b) {
    return (a === 'Security' && b === 'Communications') || (a === 'Communications' && b === 'Security');
  }

  function membraneCurve(from, to, bend = 0) {
    if (!bend) return `L ${to.x} ${to.y}`;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy) || 1;
    const controlX = (from.x + to.x) / 2 - (dy / length) * bend;
    const controlY = (from.y + to.y) / 2 + (dx / length) * bend;
    return `Q ${controlX.toFixed(2)} ${controlY.toFixed(2)} ${to.x} ${to.y}`;
  }

  function ringBend(from, to, center = { x: 50, y: 50 }) {
    const mx = (from.x + to.x) / 2;
    const my = (from.y + to.y) / 2;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const outX = mx - center.x;
    const outY = my - center.y;
    const normX = -dy;
    const normY = dx;
    const dot = normX * outX + normY * outY;
    return dot >= 0 ? 5.2 : -5.2;
  }

  function travelPath(layout, fromRoom, toRoom) {
    const from = layout[fromRoom];
    const to = layout[toRoom];
    if (!from || !to) return '';
    const start = `M ${from.x} ${from.y}`;
    if (layout.hub) {
      return `${start} L ${layout.hub.x} ${layout.hub.y} L ${to.x} ${to.y}`;
    }
    if (isBridgeLink(fromRoom, toRoom)) {
      return `${start} L ${to.x} ${to.y}`;
    }
    return `${start} ${membraneCurve(from, to, ringBend(from, to))}`;
  }

  return { rooms, layouts, shells, ringLink, isBridgeLink, membraneCurve, ringBend, travelPath };
})();
