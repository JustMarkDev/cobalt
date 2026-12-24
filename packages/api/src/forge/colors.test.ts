import { expect, test } from 'bun:test'
import { labelColorOf } from './colors'

test("GitHub's default label colours land on the nearest colour here", () => {
  expect(labelColorOf('d73a4a')).toBe('red')
  expect(labelColorOf('0075ca')).toBe('blue')
  expect(labelColorOf('cfd3d7')).toBe('gray')
  expect(labelColorOf('a2eeef')).toBe('blue')
  expect(labelColorOf('7057ff')).toBe('purple')
  expect(labelColorOf('008672')).toBe('green')
  expect(labelColorOf('e4e669')).toBe('yellow')
  expect(labelColorOf('d876e3')).toBe('purple')
  expect(labelColorOf('ffffff')).toBe('gray')
  expect(labelColorOf('#f9a03f')).toBe('orange')
  expect(labelColorOf('not a colour')).toBe('gray')
})
