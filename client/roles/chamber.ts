import {
  box as b,
  path as p,
  repeat,
  mirror,
  svg,
  deep,
  ink,
  mid,
  steel,
  pale,
  ice,
  orange,
  light,
  shade,
} from './pixels'

// The chamber and operator share an optical axis, even when the glass is cropped.
export function chamber() {
  const wall =
    b(ink, 8, 0, 224, 218, 12) +
    b(steel, 12, 3, 216, 212, 11) +
    b(deep, 16, 7, 208, 210, 11) +
    b(ink, 29, 11, 182, 200, 13) +
    b('#26435a', 33, 14, 174, 196, 14) +
    b('#193345', 37, 20, 166, 189, 13) +
    b('#0e1c31', 45, 26, 150, 180, 12) +
    b('#21354d', 47, 28, 146, 177, 11) +
    repeat(6, (i) => b(deep, 57 + i * 21, 34, 19, 160, 4) + b(steel, 58 + i * 21, 36, 17, 4)) +
    b(ink, 42, 164, 156, 32) +
    repeat(7, (i) => b(steel, 43, 166 + i * 4, 154, 2))
  const pipe =
    b(ink, 3, 0, 22, 201) +
    b(steel, 6, 0, 13, 190) +
    b(mid, 8, 0, 3, 175) +
    b(deep, 15, 0, 2, 190) +
    repeat(
      4,
      (i) =>
        b(ink, 1, 20 + i * 47, 24, 15, 2) +
        b(deep, 3, 22 + i * 47, 21, 11, 1) +
        b(mid, 4, 22 + i * 47, 19, 2) +
        b(orange, 8, 27 + i * 47, 9, 2),
    ) +
    b(ink, 21, 53, 27, 78, 3) +
    b(steel, 23, 55, 21, 74, 2) +
    b(mid, 24, 56, 2, 68) +
    b(deep, 29, 57, 13, 68) +
    repeat(12, (i) => b(ink, 30, 58 + i * 5, 12, 3)) +
    b(shade, 33, 34, 2, 16) +
    b(light, 34, 34, 1, 10) +
    b(ink, 38, 16, 15, 22, 3) +
    b(mid, 40, 18, 11, 14) +
    b(deep, 42, 19, 7, 9) +
    b(pale, 41, 31, 9, 3)
  const lamp =
    b(ink, 52, 0, 136, 22, 6) +
    b(steel, 54, 0, 132, 19, 5) +
    b(deep, 59, 2, 122, 14, 4) +
    repeat(4, (i) => b(pale, 64 + i * 29, 8, 26, 6) + b(ice, 64 + i * 29, 8, 26, 4)) +
    p('#b6faff12', 'M66 14H176L207 148H33Z')
  return svg(240, 206, wall + pipe + mirror(240, pipe) + lamp)
}
