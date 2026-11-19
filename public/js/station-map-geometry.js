window.StationMapGeometry = (() => {
  const rooms = ['Lab', 'Reactor', 'Security', 'Storage', 'MedBay', 'Communications'];
  const layouts = {
    station_core: {
      Lab: { x: 22, y: 25 },
      Reactor: { x: 50, y: 20 },
      Security: { x: 78, y: 25 },
      Storage: { x: 78, y: 74 },
      MedBay: { x: 50, y: 80 },
      Communications: { x: 22, y: 74 },
      links: 'spokes',
      hub: { x: 50, y: 50 },
    },
    outpost_ring: {
      Communications: { x: 23, y: 32 },
      Lab: { x: 50, y: 21 },
      Reactor: { x: 77, y: 32 },
      Security: { x: 77, y: 68 },
      Storage: { x: 50, y: 79 },
      MedBay: { x: 23, y: 68 },
      links: 'ring',
      vents: [['Reactor', 'MedBay'], ['Lab', 'Storage']],
    },
  };
  const shells = {
    station_core: {
      hull: 'M18 4H82L98 29V71L82 96H18L2 71V29Z',
      seam: 'M19 7H81L96 30V70L81 93H19L4 70V30Z',
      plating: 'M2 37h4l3 6v14l-3 6H2Zm96 0h-4l-3 6v14l3 6h4ZM25 4h12l2 3H23Zm38 0h12l2 3H61ZM25 96h12l2-3H23Zm38 0h12l2-3H61Z',
      ribs: 'M5 44v12m2-10v8m88-10v12m-2-10v8M17 9l-6 9m72-9 6 9M17 91l-6-9m72 9 6-9',
    },
    outpost_ring: {
      hull: 'M32 4H68C86 4 98 20 98 41V59C98 80 86 96 68 96H32C14 96 2 80 2 59V41C2 20 14 4 32 4Z',
      seam: 'M32 7H68C85 7 96 22 96 41V59C96 78 85 93 68 93H32C15 93 4 78 4 59V41C4 22 15 7 32 7Z',
      well: 'M37 37H63Q69 37 69 49V51Q69 63 63 63H37Q31 63 31 51V49Q31 37 37 37Z',
      plating: 'M2 39h4l2 5v12l-2 5H2Zm96 0h-4l-2 5v12l2 5h4ZM42 4h16l-2 3H44Zm0 92h16l-2-3H44Z',
      ribs: 'M5 46v8m90-8v8M23 8l1 3m52 0 1-3M23 92l1-3m52 0 1 3M42 41h16m-16 18h16',
    },
  };
  const ringPairs = rooms.map((room, index) => {
    const next = rooms[(index + 1) % rooms.length];
    return index === rooms.length - 1 ? [next, room] : [room, next];
  });

  function ringLink(a, b) {
    return ringPairs.some(([from, to]) => (from === a && to === b) || (from === b && to === a));
  }

  function membraneCurve(from, to, bend = 4) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy) || 1;
    const controlX = (from.x + to.x) / 2 - dy / length * bend;
    const controlY = (from.y + to.y) / 2 + dx / length * bend;
    return `Q ${controlX.toFixed(2)} ${controlY.toFixed(2)} ${to.x} ${to.y}`;
  }

  function travelPath(layout, fromRoom, toRoom) {
    const from = layout[fromRoom];
    const to = layout[toRoom];
    if (!from || !to) return '';
    const bend = rooms.indexOf(fromRoom) < rooms.indexOf(toRoom) ? 4 : -4;
    const start = `M ${from.x} ${from.y}`;
    return layout.hub
      ? `${start} ${membraneCurve(from, layout.hub)} ${membraneCurve(layout.hub, to, -4)}`
      : `${start} ${membraneCurve(from, to, bend)}`;
  }

  return {rooms, layouts, shells, ringLink, membraneCurve, travelPath};
})();
