// Copyright (c) 2026 KOLAB. All rights reserved.
import { STRINGS } from '../i18n'
import { useDj } from '../stores/djStore'

export function useT() {
  const lang = useDj((s) => s.lang)
  return STRINGS[lang]
}
