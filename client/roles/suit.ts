import {
  box as b,
  path as p,
  repeat,
  group,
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
import { type Role, infected } from './catalog'

export function torso(r: Role) {
  const suit =
    r === 'janitor'
      ? '#51406b'
      : r === 'human' || r === 'detective'
        ? steel
        : infected(r)
          ? '#583245'
          : rust
  const rim =
    r === 'janitor'
      ? '#9070ab'
      : r === 'human' || infected(r)
        ? mid
        : r === 'detective'
          ? '#9985c2'
          : orange
  return (
    b(ink, 111, 53, 60, 98, 6) +
    b(steel, 115, 56, 53, 90, 4) +
    b(deep, 136, 59, 30, 90, 3) +
    repeat(5, (i) => b(ink, 153, 66 + i * 5, 15, 3)) +
    b(mid, 151, 59, 13, 2) +
    b(light, 165, 62, 2, 14) +
    p(ink, 'M21 160V117H29V97H38V88H52V81H78V70H143V81H158V86H173V94H181V109H186V160Z') +
    b(suit, 37, 91, 31, 58, 5) +
    b(rim, 42, 88, 35, 29, 4) +
    b(gold, 46, 89, 15, 2) +
    b(deep, 51, 99, 17, 57, 3) +
    b(suit, 69, 86, 89, 84, 7) +
    b(rim, 73, 95, 74, 42, 4) +
    p(deep, 'M72 84H141V94H134V99H122V105H86V101H79V96H72Z') +
    p(steel, 'M70 86H138V91H128V95H119V99H88V96H77V92H70Z') +
    b(pale, 82, 93, 39, 2) +
    b(light, 85, 96, 16, 1) +
    repeat(2, (i) =>
      group(
        'vb-strap',
        b(ink, 0, 0, 13, 65) +
          b(deep, 2, 1, 9, 64) +
          b(steel, 2, 1, 2, 64) +
          b(mid, 0, 18, 13, 11, 2) +
          b(ink, 2, 20, 9, 7) +
          b(pale, 3, 21, 7, 2) +
          b(orange, 4, 24, 5, 2) +
          repeat(3, (j) => b(ink, 4, 35 + j * 6, 6, 3)),
        i ? 124 : 69,
        i ? 90 : 93,
      ),
    ) +
    b(ink, 84, 106, 38, 28, 3) +
    b(steel, 86, 108, 34, 23, 2) +
    b(pale, 89, 108, 28, 2) +
    b(deep, 88, 111, 30, 17, 1) +
    b(ink, 90, 113, 26, 8) +
    b(shade, 91, 114, 24, 5) +
    b(light, 92, 114, 13, 3) +
    b(ice, 92, 114, 4, 3) +
    repeat(3, (i) => b(i === 2 ? light : mid, 91 + i * 5, 124, 3, 2)) +
    b(orange, 110, 123, 5, 3) +
    b(ink, 68, 137, 76, 18) +
    b(deep, 71, 140, 72, 12) +
    b(mid, 70, 139, 18, 2) +
    b(steel, 92, 138, 22, 16, 2) +
    b(ink, 95, 141, 16, 9) +
    b(pale, 97, 143, 11, 3) +
    b(rust, 119, 140, 7, 11) +
    p(ink, 'M136 160V117H132V96H139V91H147V88H168V93H176V101H181V114H184V160Z') +
    b(suit, 140, 96, 38, 70, 6) +
    b(rim, 139, 94, 37, 27, 6) +
    b(gold, 146, 94, 20, 2) +
    b(steel, 140, 120, 39, 10, 2) +
    b(ink, 139, 125, 41, 4) +
    b(deep, 145, 134, 27, 25, 3) +
    repeat(3, (i) => b(mid, 149, 138 + i * 5, 17 - i * 3, 2)) +
    b(shade, 138, 131, 3, 27)
  )
}

export function helmet(r: Role, reflection: string) {
  const alien = infected(r)
  const shell = r === 'medic' ? ice : r === 'engineer' ? orange : alien ? mid : pale
  const lens = alien ? '#30152e' : '#124260'
  // Stepped pressure shell, glass, inner seal and ear latch.
  return group(
    'vb-helm',
    p(
      ink,
      'M87 9H127V12H137V16H144V22H150V30H155V41H159V67H155V75H149V82H141V87H125V91H84V87H75V82H69V74H64V66H60V40H64V30H69V22H75V16H81V12H87Z',
    ) +
      p(
        steel,
        'M87 12H127V15H137V19H143V25H149V33H152V43H155V66H151V74H145V80H137V84H122V87H85V84H76V78H70V69H65V39H68V30H72V23H78V19H83V15H87Z',
      ) +
      p(
        shell,
        'M88 12H126V15H135V19H141V25H146V33H144V36H133V32H123V28H84V32H71V27H74V23H78V19H83V15H88Z',
      ) +
      p(ice, 'M88 11H127V13H88V16H82V14H88ZM76 19H83V21H76ZM133 15H138V18H133Z') +
      p(mid, 'M114 15H125V18H134V22H139V27H132V24H119V21H114ZM83 24H106V26H83Z') +
      p(deep, 'M119 13H122V17H126V22H129V26H126V23H123V18H119ZM80 18H85V20H80Z') +
      b(orange, 90, 15, 6, 8) +
      b(gold, 90, 15, 2, 7) +
      b(rust, 98, 15, 2, 8) +
      b(ink, 104, 17, 7, 3) +
      p(
        ink,
        'M78 25H119V28H127V33H133V40H137V65H132V72H125V77H116V81H81V77H72V71H66V64H62V40H66V33H71V29H78Z',
      ) +
      p(mid, 'M78 28H118V30H126V33H129V36H123V33H117V31H79V34H72V39H67V35H71V31H78Z') +
      group(
        'vb-glass',
        p(lens, 'M79 33H116V36H124V41H129V62H125V69H118V73H80V70H73V65H69V41H74V36H79Z') +
          p(
            alien ? '#140e23' : '#0a213b',
            'M70 52H81V48H90V45H115V43H128V61H124V68H116V72H81V69H74V64H70Z',
          ) +
          p(ink, 'M85 64H93V59H100V54H111V49H122V64H117V68H108V70H85Z') +
          p(alien ? '#643046' : '#20758c', 'M79 33H116V36H121V39H96V41H85V45H76V49H69V41H74V36H79Z') +
          p(alien ? mid : '#77dfec', 'M79 34H109V36H86V39H79V42H74V38H79Z') +
          p(ice, 'M80 35H96V37H80ZM75 38H80V41H75ZM71 42H75V47H71Z') +
          p(shade, 'M70 57H73V62H78V65H87V68H100V71H81V68H74V64H70Z') +
          reflection +
          p(light, 'M69 55H71V61H74V65H79V68H86V70H80V68H73V65H69Z') +
          b(core, 71, 56, 2, 3) +
          b(ice, 114, 38, 4, 2) +
          b(mid, 120, 40, 2, 2),
      ) +
      p(pale, 'M70 72H74V76H82V79H113V77H124V73H130V77H126V81H116V84H83V81H76V78H70Z') +
      b(light, 82, 79, 17, 3) +
      b(core, 82, 79, 8, 2) +
      b(ink, 97, 76, 19, 9, 2) +
      repeat(3, (i) => b(mid, 100 + i * 5, 78, 2, 5)) +
      b(ink, 132, 37, 25, 37, 5) +
      b(mid, 135, 39, 20, 32, 4) +
      b(pale, 138, 39, 13, 3) +
      b(deep, 137, 44, 15, 24, 3) +
      b(steel, 139, 47, 10, 16, 2) +
      b(ink, 141, 49, 6, 12) +
      b(light, 142, 50, 4, 7) +
      b(core, 142, 50, 2, 4) +
      b(orange, 152, 47, 3, 13) +
      b(steel, 145, 28, 4, 6) +
      b(pale, 148, 31, 3, 5) +
      group('vb-scan', b(ice, 67, 41, 63, 2) + b(light, 70, 43, 56, 1)),
  )
}

// Cuff, palm and articulated fingertips sandwich the tool at its grip.
export function glove(x: number, y: number, tool: string, white = false, pinch = false) {
  const top = white ? ice : pale,
    knuckle = white ? pale : mid
  const palm =
    b(ink, -19, 0, 40, 41, 6) +
    b(deep, -16, 3, 34, 37, 5) +
    b(knuckle, -15, 6, 30, 27, 3) +
    b(ink, -11, 30, 39, 26, 4) +
    b(rust, -8, 33, 33, 20, 4) +
    b(orange, -7, 34, 29, 9, 2) +
    b(gold, -5, 34, 13, 2) +
    b(ink, 2, 34, 13, 10, 1) +
    b(mid, 4, 36, 9, 6) +
    b(ice, 5, 37, 6, 2)
  const fingers =
    repeat(pinch ? 2 : 3, (i) =>
      group(
        'vb-digit',
        b(ink, 0, 0, 18 - i * 2, 10, 2) +
          b(knuckle, 2, 1, 14 - i * 2, 7, 2) +
          b(top, 3, 1, 11 - i * 2, 4, 1) +
          b(light, 3, 1, 3, 4) +
          b(steel, 10 - i * 2, 6, 3, 2),
        pinch ? 9 - i * 3 : 5 - i,
        (pinch ? -5 : 3) + i * 9,
      ),
    ) +
    p(ink, 'M-20 8H-15V2H-9V-2H-1V1H2V8H-2V13H-6V21H-11V26H-17V21H-20Z') +
    p(knuckle, 'M-17 9H-13V4H-8V0H-2V6H-5V11H-9V18H-12V22H-16V18H-17Z') +
    p(top, 'M-17 9H-13V4H-8V0H-2V4H-7V7H-11V12H-17Z') +
    b(light, -9, 1, 6, 2) +
    b(steel, -15, 15, 5, 2)
  const wrist =
    b(ink, -17, 37, 48, 44, 6) +
    b(steel, -14, 39, 41, 39, 4) +
    b(deep, -10, 47, 35, 26, 3) +
    b(mid, -13, 46, 4, 18) +
    b(ink, 1, 53, 23, 3)
  return group('vb-grip', wrist + palm + tool + fingers, x, y)
}
