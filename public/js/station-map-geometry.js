window.StationMapGeometry = (() => {
  const rooms = ['Lab', 'Reactor', 'Security', 'Storage', 'MedBay', 'Communications'];
  const layouts = {
    station_core: {
      Lab: {x:18, y:24}, Reactor: {x:54, y:82}, Security: {x:49, y:18},
      Storage: {x:81, y:65}, MedBay: {x:22, y:68}, Communications: {x:79, y:23},
      links:'spokes', hub:{x:50, y:49},
    },
    outpost_ring: {
      Lab: {x:75, y:21}, Reactor: {x:45, y:17}, Security: {x:16, y:36},
      Storage: {x:21, y:74}, MedBay: {x:51, y:82}, Communications: {x:79, y:67},
      links:'ring',
    },
  };
  const shells = {
    station_core: {
      hull:'M2 14L9 6H27L35 23H38V8L43 2H57L62 8V25L71 9H88L94 18V34L83 43H69V48H93L98 56V78H72L63 90V98H43L38 79H13L6 69V54L13 48H30V42H10L2 34Z',
      seam:'M4 16L10 9H26L34 26H40V10L44 5H56L60 10V30L72 12H87L92 19V32L82 39H66V52H92L96 57V75H71L61 89V95H45L39 76H14L8 68V55L14 51H33V39H11L4 33Z',
      plating:'M37 33H63V42H37ZM37 54H63V61H37ZM47 64H57V94H47ZM7 23H16V28H7ZM81 55H94V73H81Z',
      ribs:'M43 32V65M57 32V65M46 35H54M46 38H54M46 58H54M63 40L74 28M34 59L23 68M70 18V3M73 15V6M81 13V4M86 10V2M89 57V72M92 57V72',
    },
    outpost_ring: {
      hull:'M93 22Q82 2 58 2H42Q3 6 2 46V56Q4 94 44 98H56Q86 96 98 62L91 52L74 51L64 63Q44 77 30 55Q25 37 44 32Q55 28 71 38L84 36Z',
      seam:'M90 22Q81 6 58 5H42Q6 9 4 46V56Q6 91 44 95H56Q85 92 95 63L90 55H75L65 67Q43 80 28 56Q22 35 44 29Q56 25 72 35L83 33Z',
      well:'M32 48Q37 33 55 37L74 44L61 59Q43 70 32 48Z',
      plating:'M6 48H26L28 55H6ZM37 9H43L46 28H40ZM37 70H44L46 95H40ZM82 36L90 22L94 26L86 39ZM89 52L95 62L91 66L84 54Z',
      ribs:'M8 49H24M8 52H24M30 14L35 29M32 12L37 28M62 7L59 27M65 8L62 28M31 67L25 84M33 69L27 86M66 70L71 90M68 68L73 88',
    },
  };
  const ringPairs = rooms.map((room, index) => {
    const next = rooms[(index + 1) % rooms.length];
    return index === rooms.length - 1 ? [next, room] : [room, next];
  });

  ringPairs.push(['Security','Communications']);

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
