import { Component, computed, input } from '@angular/core';
import type { MatchingPair } from './curriculum.model';

@Component({
  selector: 'app-matching-word',
  host: { lang: 'eu' },
  styles: `
    strong {
      font-weight: 700;
    }
  `,
  template: `
    @if (word().euSuffix; as suffix) {
      <span
        >{{ stem() }}<strong>{{ suffix }}</strong></span
      >
    } @else {
      {{ word().eu }}
    }
  `,
})
export class MatchingWord {
  readonly word = input.required<MatchingPair>();
  protected readonly stem = computed(() => {
    const { eu, euSuffix } = this.word();
    return euSuffix ? eu.slice(0, -euSuffix.length) : eu;
  });
}
