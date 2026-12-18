import {
  box as b,
  path as p,
  repeat,
  mirror,
  pulse,
  svg,
  ink,
  deep,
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
import { colors, identify, type Role } from './catalog'

const pair = (side: string) => side + mirror(48, side)
const emblems: Record<Role, () => string> = {
  medic: () =>
    pair(
      p(shade, 'M1 11H5V7H13V39H9V35H5V30H1Z') +
        p(light, 'M1 11H5V7H13V11H7V15H5V29H1ZM5 29H9V33H13V38H9V35H5Z') +
        b(core, 2, 13, 2, 8),
    ) +
    b(mid, 15, 2, 18, 8, 1) +
    b(ice, 15, 2, 18, 5, 1) +
    b(pale, 18, 10, 12, 4) +
    b(light, 14, 13, 20, 32, 4) +
    b(shade, 16, 16, 16, 25, 2) +
    b(deep, 18, 17, 12, 8) +
    b(core, 19, 17, 3, 6) +
    b(light, 25, 20, 3, 3) +
    pulse(ice, 13, 32),
  human: () =>
    pair(b(rust, 13, 2, 8, 14) + b(orange, 13, 2, 6, 12) + b(gold, 13, 2, 3, 9)) +
    b(light, 8, 13, 32, 33, 4) +
    b(shade, 11, 16, 26, 27, 3) +
    b(ink, 14, 18, 20, 22, 2) +
    p(core, 'M25 17H31V21H28V24H25V26H31V30H27V34H23V38H18V34H21V30H16V26H19V22H22V19H25Z') +
    b(pale, 9, 15, 3, 10) +
    b(ice, 11, 13, 17, 3) +
    b(mid, 13, 41, 22, 3),
  engineer: () =>
    p(mid, 'M3 9H9V22H15V28H28V23H35V10H30V3H38V7H43V13H46V26H42V32H34V36H22V41H17V46H4V34H9V29H4Z') +
    p(pale, 'M3 8H9V23H12V29H8V26H3ZM4 34H9V30H15V35H10V40H4ZM30 3H38V7H43V13H39V10H34V7H30Z') +
    b(shade, 11, 4, 22, 22, 5) +
    b(light, 12, 4, 20, 19, 5) +
    b(ink, 16, 8, 12, 12, 2) +
    p(core, 'M22 5H27V10H23V13H28V16H24V20H20V24H17V18H20V16H16V13H19V9H22Z') +
    b(ink, 10, 37, 4, 5),
  detective: () =>
    repeat(
      3,
      (i) =>
        b(i === 2 ? shade : mid, 6 + i * 13, 28, 10, 17, 2) +
        b(ink, 8 + i * 13, 33, 6, 8) +
        (i === 2 ? '' : b(light, 9 + i * 13, 34, 4, 5)),
    ) +
    p(light, 'M1 14H6V9H12V5H36V9H42V14H47V24H42V29H36V32H12V29H6V24H1Z') +
    b(deep, 5, 10, 38, 17, 5) +
    b(shade, 14, 8, 20, 21, 4) +
    b(light, 17, 10, 14, 17, 3) +
    b(ink, 20, 13, 8, 11, 2) +
    b(ice, 18, 11, 6, 6, 1),
  parasite: () =>
    p(
      mid,
      'M3 15H7V10H12V5H35V9H29V14H12V18H9V28H17V33H11V40H6V34H3ZM45 16V34H41V39H35V44H14V40H20V36H32V33H37V29H40V19Z',
    ) +
    p(pale, 'M7 10H12V5H34V8H16V11H11V15H7ZM23 36H36V33H41V38H35V40H23Z') +
    p(light, 'M37 3H43V9H38V16H34V22H29V27H24V33H19V38H14V45H8V39H12V33H16V28H21V22H25V17H31V11H37Z') +
    repeat(3, (i) => b(core, 13 + i * 6, 18 + i * 4, 8, 3) + b(core, 18 + i * 6, 21 + i * 4, 3, 3)),
  alpha: () =>
    pair(
      p(shade, 'M2 6H8V10H12V17H8V27H12V32H16V37H22V44H15V41H9V36H5V30H1V12H2Z') +
        p(core, 'M1 5H5V11H8V15H5V29H1ZM10 3H14V8H18V14H15V26H19V32H15V29H11V24H9V16H12V11H10Z') +
        b(light, 18, 13, 5, 14, 1) +
        b(light, 19, 34, 3, 6),
    ),
  janitor: () =>
    b(mid, 13, 3, 25, 8, 2) +
    b(pale, 16, 3, 18, 3) +
    b(light, 10, 11, 31, 30, 4) +
    b(shade, 13, 14, 25, 23, 3) +
    b(ink, 15, 16, 21, 19, 2) +
    p(core, 'M18 19H32V22H35V30H31V33H21V30H18V24H28V27H22V29H31V22H18Z') +
    b(mid, 14, 40, 23, 5, 1) +
    b(light, 4, 25, 4, 5) +
    b(core, 1, 33, 5, 3) +
    b(shade, 6, 39, 4, 3),
}

// Hand-hinted silhouettes for list rows. Never scale a detailed badge down to 16.
const mini: Record<Role, string> = {
  medic: 'M0 3H4V5H2V11H0ZM16 5H14V11H12V13H16ZM5 1H11V4H5ZM6 5H10V7H11V14H10V15H6V14H5V7H6Z',
  human: 'M4 0H7V4H9V0H12V4H14V14H12V16H4V14H2V4H4ZM5 6V13H11V6ZM7 7H9V12H7Z',
  engineer: 'M2 3H4V8H9V6H12V1H14V3H16V10H13V12H8V14H6V16H1V13H3V11H1V5H2ZM6 2H10V6H6Z',
  detective:
    'M0 5H2V3H5V2H11V3H14V5H16V10H13V12H3V10H0ZM3 5V9H13V5ZM6 5H10V9H6ZM3 13H6V16H3ZM8 13H10V15H8Z',
  parasite:
    'M0 5H2V3H4V1H11V3H8V5H3V10H5V12H1ZM15 4V12H13V15H5V13H9V11H13V6ZM11 4H13V6H11V8H9V10H7V12H5V10H7V8H9V6H11Z',
  alpha:
    'M0 2H3V8H5V11H7V15H4V12H2V10H0ZM5 0H7V3H9V0H11V8H9V11H7V8H5ZM13 2H16V10H14V12H12V15H9V11H11V8H13Z',
  janitor: 'M6 2H10V5H15V11H10V14H6ZM1 4H4V7H1ZM2 10H5V12H2Z',
}
export function badge(key: Role, small = false) {
  const size = small ? 16 : 48
  return svg(size, size, small ? `<g fill-rule="evenodd">${p(light, mini[key])}</g>` : emblems[key]())
}
export function insignia(team: string, variant?: string) {
  const key = identify(team, variant)
  return `<span class="vb-mark" style="${colors(key)}">${badge(key, true)}</span>`
}
