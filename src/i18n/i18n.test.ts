// Copyright (c) 2026 KOLAB. All rights reserved.
import { expect, it } from 'vitest'
import { en } from './en'
import { ru } from './ru'

it('в русском и английском одинаковые ключи и нет пустых строк', () => {
  expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort())
  for (const v of [...Object.values(en), ...Object.values(ru)]) expect(v.trim().length).toBeGreaterThan(0)
})
