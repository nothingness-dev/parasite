import {
  box as b,
  path as p,
  repeat,
  group,
  mirror,
  svg,
  pulse,
  ink,
  deep,
  steel,
  mid,
  pale,
  ice,
  rust,
  orange,
  gold,
  light,
  shade,
  core,
} from './pixels'
import { torso, helmet, glove } from './suit'
import type { Role } from './catalog'

function medic() {
  const plate =
    p(shade, 'M26 62H34V99H26V94H21V70H26Z') +
    p(light, 'M26 62H34V65H28V70H23V89H21V69H26ZM24 91H27V96H32V99H26V95H24Z') +
    b(core, 22, 71, 2, 8) +
    b(light, 27, 75, 2, 8)
  const vial =
    b(ink, -14, -47, 28, 70, 5) +
    b(steel, -12, -44, 24, 59, 3) +
    b(pale, -11, -46, 22, 9, 2) +
    b(ice, -9, -46, 17, 3) +
    repeat(4, (i) => b(mid, -7 + i * 5, -42, 2, 4)) +
    b(ink, -12, -36, 24, 32) +
    b(light, -11, -34, 22, 29, 2) +
    b(shade, -9, -31, 18, 23, 1) +
    b('#103b42', -8, -30, 16, 10) +
    b(core, -7, -28, 2, 6) +
    b(light, 3, -27, 4, 4, 1) +
    b(ice, 4, -27, 2, 2) +
    pulse(ice, -11, -14) +
    b(light, -6, -3, 11, 4) +
    b(ink, -6, 3, 11, 14) +
    b(shade, -4, 5, 7, 9)
  const pack =
    b(ink, 137, 87, 44, 38, 5) +
    b(mid, 140, 90, 38, 32, 3) +
    b(pale, 140, 90, 34, 27, 3) +
    b(ice, 143, 90, 27, 4) +
    b(steel, 169, 96, 7, 22) +
    b(deep, 140, 103, 37, 4) +
    b(orange, 144, 96, 14, 4) +
    b(ink, 149, 102, 11, 12, 1) +
    b(mid, 151, 103, 7, 8) +
    b(light, 152, 104, 5, 3) +
    b(deep, 168, 113, 5, 5)
  return (
    helmet(
      'medic',
      group(
        'vb-flare',
        pulse(light, 81, 57) + b(shade, 78, 49, 2, 12) + b(shade, 106, 49, 2, 12) + b(core, 86, 57, 3, 2),
      ),
    ) +
    pack +
    group('vb-wing', plate) +
    mirror(96, group('vb-wing', plate)) +
    glove(48, 103, vial, true)
  )
}

function human() {
  const windows = repeat(
    3,
    (i) =>
      b(shade, 80 + i * 11, 49 - i * 2, 8, 10) +
      b(light, 81 + i * 11, 50 - i * 2, 5, 5) +
      b(ice, 81 + i * 11, 50 - i * 2, 2, 4),
  )
  const lamp =
    b(ink, 139, 77, 31, 30, 4) +
    b(mid, 142, 80, 25, 21, 3) +
    b(ink, 144, 82, 21, 16, 2) +
    b(gold, 146, 84, 16, 11, 2) +
    b(ice, 147, 85, 12, 8, 1) +
    b(orange, 151, 102, 13, 3)
  const fuse =
    b(ink, -11, -39, 22, 49, 3) +
    repeat(2, (i) => b(rust, -9 + i * 12, -50, 6, 13) + b(gold, -9 + i * 12, -50, 3, 10)) +
    b(orange, -10, -39, 20, 6, 1) +
    b(gold, -8, -39, 12, 2) +
    b(light, -9, -32, 18, 29, 2) +
    b(shade, -7, -30, 14, 24) +
    p(ice, 'M-5 -31H-2V-24H3V-29H5V-22H1V-17H-3V-12H3V-6H0V-10H-6V-19H-2V-22H-5Z') +
    b(orange, -10, -3, 20, 6)
  return (
    helmet('human', windows) +
    lamp +
    b(ink, 22, 39, 47, 22, 4) +
    b(steel, 24, 41, 43, 17, 2) +
    b(ink, 31, 51, 29, 9) +
    repeat(3, (i) =>
      group('vb-lamp vb-lamp' + i, b(light, 29 + i * 12, 44, 9, 4) + b(ice, 30 + i * 12, 44, 5, 2)),
    ) +
    group('vb-insert', glove(46, 104, fuse, false, true))
  )
}

function engineer() {
  const mask =
    b(ink, 66, 0, 73, 28, 6) +
    b(rust, 68, 2, 69, 23, 4) +
    b(orange, 69, 2, 64, 19, 4) +
    b(gold, 74, 2, 55, 3) +
    b(deep, 76, 7, 47, 16, 2) +
    b(ink, 79, 9, 41, 12) +
    b(steel, 80, 10, 38, 6) +
    b(mid, 80, 10, 22, 2) +
    b(ice, 82, 10, 9, 2) +
    repeat(3, (i) => b(rust, 126, 6 + i * 5, 5, 3)) +
    b(ink, 131, 19, 15, 15, 3) +
    b(mid, 134, 22, 9, 9, 2) +
    b(deep, 136, 24, 5, 5)
  const socket =
    b(ink, 30, 47, 32, 29, 7) +
    b(mid, 32, 49, 28, 25, 6) +
    b(deep, 35, 52, 22, 19, 5) +
    b(light, 40, 56, 12, 11, 2)
  const wrench =
    p(ink, 'M-20 -64H-7V-52H-11V-39H8V-45H13V-61H22V-35H17V-28H8V13H-8V-29H-16V-35H-22V-58H-20Z') +
    p(mid, 'M-18 -61H-10V-54H-14V-37H11V-42H16V-58H20V-35H15V-31H6V-6H-6V-31H-14V-36H-20V-54H-18Z') +
    b(pale, -18, -61, 6, 6) +
    b(ice, -20, -53, 3, 15) +
    b(pale, -5, -31, 4, 24) +
    b(orange, -8, -15, 16, 12) +
    b(ink, -6, -12, 12, 3)
  return (
    helmet('engineer', b(light, 77, 56, 14, 3) + b(gold, 93, 54, 3, 3)) +
    mask +
    repeat(
      3,
      (i) =>
        b(ink, 134 + i * 2, 85 + i * 10, 45, 15, 4) +
        b(rust, 136 + i * 2, 87 + i * 10, 41, 10, 2) +
        b(orange, 139 + i * 2, 87 + i * 10, 33, 4),
    ) +
    p(ink, 'M68 135H99V143H141V114H158V151H152V158H90V151H68Z') +
    p(shade, 'M72 139H97V147H145V116H153V150H149V154H93V147H72Z') +
    group('vb-current', b(light, 99, 147, 48, 2) + b(light, 145, 118, 2, 31) + b(core, 142, 113, 13, 5)) +
    socket +
    group('vb-turn', glove(46, 108, wrench)) +
    group('vb-contact', b(gold, 27, 36, 15, 7) + b(ice, 40, 36, 5, 7)) +
    b(gold, 46, 36, 15, 7) +
    group('vb-sparks', b(core, 38, 28, 3, 5) + b(light, 26, 19, 3, 3) + b(ice, 54, 25, 4, 3))
  )
}

function detective() {
  const tracks = repeat(3, (i) => b(i === 2 ? shade : light, 86 + i * 8, 59 - i * 4, 6, 3))
  const lens =
    b(ink, 67, 42, 41, 24, 3) +
    b(mid, 69, 44, 37, 20, 2) +
    b(ink, 72, 46, 31, 16) +
    b(shade, 74, 47, 9, 13) +
    b(core, 75, 47, 5, 6) +
    tracks +
    b(light, 69, 49, 2, 10)
  const reader =
    b(ink, -7, -1, 15, 24) +
    b(ink, -25, -37, 50, 43, 4) +
    b(mid, -23, -35, 46, 38, 3) +
    b(deep, -21, -32, 42, 32, 2) +
    b(shade, -18, -30, 36, 24) +
    b(ink, -16, -28, 32, 20) +
    repeat(3, (i) => b(light, -12 + i * 8, -15 - i * 4, i === 2 ? 2 : 6, 3)) +
    b(core, 9, -25, 2, 2) +
    group('vb-sweep', b(core, -15, -10, 30, 2)) +
    b(orange, -14, -4, 8, 2) +
    b(pale, -19, -35, 28, 2)
  return (
    group('vb-nod', helmet('detective', lens), -5, 3) +
    p(ink, 'M105 99H118V92H133V79H146V69H166V99H152V106H130V112H105Z') +
    p('#524179', 'M111 101H122V95H136V82H149V72H162V93H150V102H128V108H111Z') +
    b(light, 150, 73, 12, 3) +
    b(shade, 134, 89, 10, 12) +
    glove(41, 111, reader)
  )
}

function parasite() {
  const teeth = repeat(
    3,
    (i) => b(pale, 91 + i * 9, 44 + i * 2, 5, 6) + b(core, 93 + i * 9, 50 + i * 2, 2, 4),
  )
  const split =
    p(shade, 'M77 71H83V64H89V56H94V48H101V42H112V37H121V42H115V48H110V57H102V63H94V67H90V72H83V76H77Z') +
    p(light, 'M82 72V66H90V58H96V51H102V46H108V42H115V45H110V49H105V54H100V61H94V65H90V69H86V72Z') +
    teeth
  const fingers = repeat(
    4,
    (i) =>
      b('#93ebfc', 76 + i * 4, 50 - i, 2, 7 + i) +
      b(mid, 75 + i * 4, 58, 2, 4) +
      b(pale, 74 + i * 4, 63, 2, 3),
  )
  const coil =
    p(shade, 'M89 69H96V81H90V88H78V93H57V89H48V79H41V75H37V71H47V75H53V84H76V82H84V77H89Z') +
    p(light, 'M91 72H93V81H87V86H77V89H56V87H75V84H85V79H91Z')
  return (
    helmet('parasite', fingers + group('vb-slip', split)) +
    glove(
      45,
      106,
      b(ink, -10, -31, 20, 47, 3) +
        b(steel, -8, -29, 16, 28, 2) +
        b('#80e7fc', -6, -24, 12, 12) +
        b(ice, -4, -23, 5, 6),
      true,
    ) +
    group('vb-coil', coil + group('', coil, 16, 9) + group('', coil, 29, 16) + b(core, 55, 85, 9, 2))
  )
}

function alpha() {
  const hook =
    p('#ad7668', 'M0 0H14V-14H8V-31H11V-38H16V-43H22V-47H13V-44H7V-39H2V-33H-2V-24H-5V-7H0Z') +
    p(core, 'M-5 -7V-24H-2V-33H2V-39H7V-44H13V-47H22V-45H14V-41H9V-36H5V-29H2V-10Z')
  const bite =
    p(light, 'M75 49H84V52H92V55H102V52H110V48H121V53H116V58H108V61H87V57H80V54H75Z') +
    repeat(4, (i) => b(core, 83 + i * 9, 55, 3, 6) + b(gold, 84 + i * 9, 61, 2, 3))
  const veins =
    p(shade, 'M104 86H110V98H99V104H80V113H67V119H45V112H62V107H74V99H92V93H104Z') +
    p(light, 'M105 88H107V96H97V102H78V111H65V115H51V113H63V109H76V100H95V94H105Z')
  return (
    group('', hook, 53, 93) +
    mirror(220, group('', hook, 49, 90)) +
    group('', helmet('alpha', bite), -7, 7) +
    b(ink, 132, 99, 46, 22, 5) +
    repeat(3, (i) => b(shade, 137 + i * 11, 100, 8, 18, 2) + b(core, 137 + i * 11, 100, 6, 5)) +
    glove(
      43,
      108,
      repeat(3, (i) => group('', hook, i * 9 - 8, 14 + i * 5)),
    ) +
    veins +
    group('vb-pair', pulse(core, 74, 103) + pulse(core, 48, 116))
  )
}

function janitor() {
  const tank =
    b(ink, 155, 35, 32, 92, 6) +
    b(steel, 158, 38, 26, 84, 4) +
    b('#796495', 159, 49, 19, 64) +
    b(shade, 161, 54, 14, 44) +
    b(ink, 163, 56, 10, 40) +
    b(light, 165, 71, 6, 23) +
    b(core, 165, 73, 2, 19) +
    b(pale, 160, 42, 20, 3) +
    repeat(3, (i) => b(mid, 165, 60 + i * 4, 4, 2))
  const hose =
    p(ink, 'M163 104H183V143H176V151H81V145H60V131H85V136H163Z') +
    repeat(14, (i) => b('#65577d', 78 + i * 7, 138, 5, 11) + b(mid, 78 + i * 7, 138, 4, 3)) +
    repeat(5, (i) => b(steel, 165, 106 + i * 6, 16, 4))
  const nozzle =
    b(ink, 13, 22, 9, 21) +
    b(mid, 15, 25, 4, 15) +
    b(ink, -11, -11, 24, 40, 3) +
    b(steel, -9, -9, 20, 31, 2) +
    b(light, -9, -8, 19, 4) +
    b(ink, -27, -17, 29, 20, 3) +
    b(mid, -24, -15, 21, 14) +
    b(ink, -32, -23, 12, 32, 2) +
    b(light, -31, -21, 5, 28) +
    b(core, -31, -16, 3, 11)
  return (
    tank +
    helmet('janitor', b(light, 79, 57, 17, 3) + repeat(3, (i) => b(core, 82 + i * 6, 51 - i * 2, 3, 3))) +
    b(deep, 73, 62, 46, 12, 3) +
    repeat(5, (i) => b(mid, 80 + i * 7, 64, 4, 7)) +
    b(light, 81, 64, 3, 5) +
    hose +
    b(steel, 0, 119, 25, 7) +
    b(pale, 1, 119, 23, 2) +
    b(ink, 11, 119, 6, 2) +
    b(mid, 8, 121, 5, 2) +
    glove(56, 102, nozzle) +
    group('vb-dust', b(core, 12, 103, 3, 3) + b(light, 6, 110, 2, 2) + b(mid, 17, 96, 2, 3))
  )
}

export function portrait(role: Role) {
  return svg(
    192,
    160,
    torso(role) + { medic, human, engineer, detective, parasite, alpha, janitor }[role](),
  )
}
