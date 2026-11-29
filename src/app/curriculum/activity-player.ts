import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  model,
  output,
  signal,
  ViewChild,
} from '@angular/core';
import { BilingualText } from '../bilingual-text';
import { Icon, type IconName } from '../icon';
import type { AttemptOutcome } from './attempt.service';
import type {
  GapFillItem,
  MatchingItem,
  MultipleChoiceItem,
  TranslationItem,
  WordOrderItem,
  ImageChoiceItem,
  ImageWriteItem,
  BilingualText as BilingualTextValue,
} from './curriculum.model';
import type { PracticeFeedback } from './practice-progress';
import { normalizeAnswer, normalizeVocabularyAnswer } from './answer-normalization.mjs';
import { MatchingWord } from './matching-word';

export type ExerciseQuestion =
  | {
      kind: 'image-choice';
      title: BilingualTextValue;
      instructions: BilingualTextValue;
      item: ImageChoiceItem;
    }
  | {
      kind: 'image-write';
      title: BilingualTextValue;
      instructions: BilingualTextValue;
      item: ImageWriteItem;
    }
  | {
      kind: 'gap-fill';
      title: BilingualTextValue;
      instructions: BilingualTextValue;
      item: GapFillItem;
    }
  | {
      kind: 'translation';
      title: BilingualTextValue;
      instructions: BilingualTextValue;
      item: TranslationItem;
    }
  | {
      kind: 'multiple-choice';
      title: BilingualTextValue;
      instructions: BilingualTextValue;
      item: MultipleChoiceItem;
    }
  | {
      kind: 'word-order';
      title: BilingualTextValue;
      instructions: BilingualTextValue;
      item: WordOrderItem;
    }
  | {
      kind: 'matching';
      title: BilingualTextValue;
      instructions: BilingualTextValue;
      item: MatchingItem;
    };

type MatchingSelection = { side: 'eu' | 'fr'; index: number } | null;

export interface ItemAttempt {
  itemId: string;
  outcome: AttemptOutcome;
}

export interface ItemResponse {
  itemId: string;
  outcome: AttemptOutcome;
  answer: string;
  attemptId: string;
  occurredAt: number;
}

@Component({
  selector: 'app-activity-feedback',
  imports: [BilingualText, Icon],
  host: {
    role: 'status',
    '[attr.data-result]': 'result()',
  },
  styles: `
    :host {
      display: grid;
      grid-template-columns: 1.5rem minmax(0, 1fr);
      align-items: start;
      gap: 0.6rem;
    }

    .feedback-icon {
      text-align: center;
    }
  `,
  template: `
    <app-icon class="feedback-icon" [name]="symbols[result()]" />
    <app-bilingual-text mode="stacked" [eu]="labels[result()].eu" [fr]="labels[result()].fr" />
  `,
})
class ActivityFeedback {
  readonly result = input.required<AttemptOutcome>();
  protected readonly symbols: Record<AttemptOutcome, IconName> = {
    correct: 'check',
    'correct-with-warning': 'warning',
    almost: 'almost',
    incorrect: 'close',
  };
  protected readonly labels = {
    correct: { eu: 'Zuzena.', fr: 'Correct.' },
    'correct-with-warning': {
      eu: 'Erantzuna onartua da, baina beste bat espero zen.',
      fr: 'Réponse acceptée, mais une autre était attendue.',
    },
    almost: { eu: 'Ia!', fr: 'Presque !' },
    incorrect: { eu: 'Saiatu berriro.', fr: 'Incorrect.' },
  };
}

@Component({
  selector: 'app-exercise-hint',
  imports: [BilingualText, Icon],
  styles: `
    :host {
      display: grid;
      justify-items: start;
      gap: 0.5rem;
    }

    .hint-toggle {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      min-height: 2.75rem;
      padding: 0.4rem 0.8rem;
      border: 1px solid var(--app-border-strong);
      border-radius: 0.6rem;
      background: transparent;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }

    .hint-toggle[aria-expanded='true'] {
      border-color: var(--chapter-accent);
    }

    .hint-toggle:focus-visible {
      outline: 3px solid var(--chapter-accent);
      outline-offset: 3px;
    }

    .hint-panel {
      display: grid;
      gap: 0.5rem;
      width: 100%;
      box-sizing: border-box;
      margin: 0;
      padding: 0.75rem 1rem;
      border-left: 4px solid var(--chapter-accent);
      border-radius: 0.65rem;
      background: var(--app-surface-muted);
      list-style: none;
    }
  `,
  template: `
    <button
      type="button"
      class="hint-toggle"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="panelId"
      (click)="toggled.emit()"
    >
      <app-icon name="hint" />
      <app-bilingual-text mode="stacked" eu="Laguntza" fr="Aide" />
    </button>
    @if (open()) {
      <ul class="hint-panel" [id]="panelId">
        @for (line of lines(); track $index) {
          <li><app-bilingual-text mode="reveal" [eu]="line.eu" [fr]="line.fr" /></li>
        }
      </ul>
    }
  `,
})
export class ExerciseHint {
  readonly lines = input.required<BilingualTextValue[]>();
  readonly open = input.required<boolean>();
  readonly toggled = output<void>();
  protected readonly panelId = 'exercise-hint';
}

@Component({
  selector: 'app-activity-player',
  imports: [ActivityFeedback, BilingualText, ExerciseHint, Icon, MatchingWord],
  styleUrls: ['./activity-player.css'],
  host: {
    role: 'region',
    tabindex: '-1',
    '[attr.aria-labelledby]': "'exercise-heading'",
  },
  template: `
    @let currentQuestion = question();
    <article class="exercise-item">
      <h2 id="exercise-heading">
        <app-bilingual-text
          mode="stacked"
          [eu]="currentQuestion.title.eu"
          [fr]="currentQuestion.title.fr"
        />
      </h2>
      <p class="instructions">
        <app-bilingual-text
          mode="reveal"
          [eu]="currentQuestion.instructions.eu"
          [fr]="currentQuestion.instructions.fr"
        />
      </p>
      @switch (currentQuestion.kind) {
        @case ('image-choice') {
          @if (imageUrl(); as url) {
            <img
              class="vocabulary-image"
              [src]="url"
              [alt]="currentQuestion.item.word.fr"
              lang="fr"
              (error)="imageFailed.emit()"
            />
          }
          <fieldset class="choices image-choices" aria-label="Erantzun-aukerak / Choix de réponse">
            @for (choice of imageChoices(); track choice) {
              <button
                type="button"
                class="choice"
                [disabled]="!!feedback()"
                [attr.aria-pressed]="feedback()?.answer === choice"
                (click)="gradeImageChoice(currentQuestion.item, choice)"
              >
                <span lang="eu">{{ choice }}</span>
              </button>
            }
          </fieldset>
        }
        @case ('image-write') {
          @if (imageUrl(); as url) {
            <img
              class="vocabulary-image"
              [src]="url"
              [alt]="currentQuestion.item.word.fr"
              lang="fr"
              (error)="imageFailed.emit()"
            />
          }
          @if (feedback(); as result) {
            <p class="answer" lang="eu">{{ result.answer }}</p>
          } @else {
            <form autocomplete="off" (submit)="grade(currentQuestion.item, $event)">
              <label class="answer">
                <app-bilingual-text mode="stacked" eu="Erantzuna" fr="Réponse" />
                <input
                  #answerInput
                  type="text"
                  name="exercise-answer"
                  lang="eu"
                  [value]="answer()"
                  (input)="updateAnswer($event)"
                  autocomplete="off"
                  autocapitalize="off"
                  [spellcheck]="false"
                />
              </label>
              <button type="submit" [disabled]="!canSubmit()">
                <app-icon name="check" />
                <app-bilingual-text mode="stacked" eu="Egiaztatu" fr="Vérifier" />
              </button>
            </form>
          }
        }
        @case ('gap-fill') {
          @let blank = currentQuestion.item.prompt.eu.indexOf('___');
          @if (currentQuestion.item.hint?.length) {
            <app-exercise-hint
              [lines]="currentQuestion.item.hint!"
              [open]="hintOpen()"
              (toggled)="toggleHint()"
            />
          }
          <form autocomplete="off" (submit)="grade(currentQuestion.item, $event)">
            <p class="prompt">
              <span lang="eu">{{ currentQuestion.item.prompt.eu.slice(0, blank) }}</span>
              @if (feedback(); as result) {
                <span
                  class="gap-answer"
                  [class.answer-error]="
                    result.outcome === 'incorrect' || result.outcome === 'almost'
                  "
                  [attr.lang]="answerLang(currentQuestion, result.answer)"
                  >{{ result.answer }}</span
                >
              } @else {
                <label class="inline-answer">
                  <app-bilingual-text
                    mode="stacked"
                    class="visually-hidden"
                    eu="Erantzuna"
                    fr="Réponse"
                  />
                  <input
                    #answerInput
                    type="text"
                    name="exercise-answer"
                    aria-describedby="gap-prompt-translation"
                    [value]="answer()"
                    (input)="updateAnswer($event)"
                    autocomplete="off"
                  />
                </label>
              }
              <span lang="eu">{{ currentQuestion.item.prompt.eu.slice(blank + 3) }}</span>
            </p>
            <p id="gap-prompt-translation" class="prompt-translation" lang="fr">
              {{ currentQuestion.item.prompt.fr }}
            </p>
            @if (!feedback()) {
              <button type="submit" [disabled]="!canSubmit()">
                <app-icon name="check" />
                <app-bilingual-text mode="stacked" eu="Egiaztatu" fr="Vérifier" />
              </button>
            }
          </form>
        }
        @case ('multiple-choice') {
          @if (currentQuestion.item.promptLanguage === 'fr') {
            <p id="choice-prompt" lang="fr">{{ currentQuestion.item.prompt.fr }}</p>
          } @else {
            <app-bilingual-text
              mode="reveal"
              [eu]="currentQuestion.item.prompt.eu"
              [fr]="currentQuestion.item.prompt.fr"
            />
          }
          @if (currentQuestion.item.hint?.length) {
            <app-exercise-hint
              [lines]="currentQuestion.item.hint!"
              [open]="hintOpen()"
              (toggled)="toggleHint()"
            />
          }
          <fieldset
            class="choices"
            aria-label="Erantzun-aukerak / Choix de réponse"
            [attr.aria-describedby]="
              currentQuestion.item.promptLanguage === 'fr' ? 'choice-prompt' : null
            "
          >
            @for (choice of choices(); track choice.id) {
              <button
                type="button"
                class="choice"
                (click)="gradeChoice(currentQuestion.item, choice.id)"
                [disabled]="!!feedback()"
                [attr.aria-pressed]="feedback()?.answer === choice.id"
              >
                <span [attr.lang]="choice.lang">{{ choice.text }}</span>
              </button>
            }
          </fieldset>
        }
        @case ('word-order') {
          @let words = wordLabels();
          <app-bilingual-text
            mode="reveal"
            [eu]="currentQuestion.item.prompt.eu"
            [fr]="currentQuestion.item.prompt.fr"
          />
          @if (currentQuestion.item.hint?.length) {
            <app-exercise-hint
              [lines]="currentQuestion.item.hint!"
              [open]="hintOpen()"
              (toggled)="toggleHint()"
            />
          }
          @if (feedback(); as result) {
            <p class="answer" [attr.lang]="answerLang(currentQuestion, result.answer)">
              {{ wordOrderFeedback(currentQuestion.item, result) }}
            </p>
          } @else {
            <div class="word-answer" aria-label="Erantzuna / Réponse">
              @for (wordIndex of selectedWords(); track $index) {
                <button class="word" type="button" (click)="removeWord(wordIndex, words)">
                  <span lang="eu">{{ words[wordIndex] }}</span>
                </button>
              }
              @if (!selectedWords().length) {
                <app-bilingual-text
                  mode="reveal"
                  class="empty-answer"
                  eu="Hautatu hitzak erantzuna osatzeko."
                  fr="Choisissez les mots pour composer la réponse."
                />
              }
            </div>
            <div class="word-bank">
              @for (word of words; track $index) {
                @if (!selectedWords().includes($index)) {
                  <button class="word" type="button" (click)="selectWord($index, words, $event)">
                    <span lang="eu">{{ word }}</span>
                  </button>
                }
              }
            </div>
            <div class="word-actions">
              <button class="secondary" type="button" (click)="resetWords()">
                <app-icon name="restart" />
                <app-bilingual-text mode="stacked" eu="Hasi berriz" fr="Recommencer" />
              </button>
              <button
                #wordSubmitButton
                type="button"
                (click)="grade(currentQuestion.item)"
                [disabled]="!canSubmit()"
              >
                <app-icon name="check" />
                <app-bilingual-text mode="stacked" eu="Egiaztatu" fr="Vérifier" />
              </button>
            </div>
          }
        }
        @case ('matching') {
          @let pairs = currentQuestion.item.pairs;
          @if (currentQuestion.item.hint?.length) {
            <app-exercise-hint
              [lines]="currentQuestion.item.hint!"
              [open]="hintOpen()"
              (toggled)="toggleHint()"
            />
          }
          @if (feedback(); as result) {
            <ul class="matching-result">
              @for (link of answeredLinks(result.answer, pairs.length); track $index) {
                @let right = link === $index;
                <li [class.answer-error]="!right">
                  <app-icon class="matching-mark" [name]="right ? 'check' : 'close'" />
                  <app-matching-word [word]="pairs[$index]" />
                  <span class="matching-arrow" aria-hidden="true">↔</span>
                  <span lang="fr">
                    @if (right) {
                      {{ pairs[$index].fr }}
                    } @else {
                      @if (link !== null) {
                        <s>{{ pairs[link].fr }}</s>
                      }
                      <strong>{{ pairs[$index].fr }}</strong>
                    }
                  </span>
                </li>
              }
            </ul>
          } @else {
            <div class="matching-board">
              <ul class="matching-column" aria-label="Euskara / Basque">
                @for (pair of pairs; track $index) {
                  <li>
                    <button
                      type="button"
                      class="matching-option"
                      [class.linked]="links()[$index] !== null"
                      [attr.aria-pressed]="isSelected('eu', $index)"
                      (click)="pick('eu', $index, $event)"
                    >
                      @if (links()[$index] !== null) {
                        <span class="matching-badge">{{ $index + 1 }}</span>
                      }
                      <app-matching-word [word]="pair" />
                    </button>
                  </li>
                }
              </ul>
              <ul class="matching-column" aria-label="Frantsesa / Français">
                @for (frIndex of frenchOrder(); track frIndex) {
                  @let euIndex = links().indexOf(frIndex);
                  <li>
                    <button
                      type="button"
                      class="matching-option"
                      [class.linked]="euIndex !== -1"
                      [attr.aria-pressed]="isSelected('fr', frIndex)"
                      (click)="pick('fr', frIndex, $event)"
                    >
                      @if (euIndex !== -1) {
                        <span class="matching-badge">{{ euIndex + 1 }}</span>
                      }
                      <span lang="fr">{{ pairs[frIndex].fr }}</span>
                    </button>
                  </li>
                }
              </ul>
            </div>
            <div class="word-actions">
              <button class="secondary" type="button" (click)="resetLinks()">
                <app-icon name="restart" />
                <app-bilingual-text mode="stacked" eu="Hasi berriz" fr="Recommencer" />
              </button>
              <button
                #matchingSubmitButton
                type="button"
                (click)="gradeMatching(currentQuestion.item)"
                [disabled]="!allLinked()"
              >
                <app-icon name="check" />
                <app-bilingual-text mode="stacked" eu="Egiaztatu" fr="Vérifier" />
              </button>
            </div>
          }
        }
        @case ('translation') {
          <app-bilingual-text
            mode="stacked"
            [eu]="
              currentQuestion.item.direction === 'eu-fr'
                ? 'Euskaratik frantsesera'
                : 'Frantsesetik euskarara'
            "
            [fr]="
              currentQuestion.item.direction === 'eu-fr'
                ? 'Du basque vers le français'
                : 'Du français vers le basque'
            "
          />
          <p class="source" [attr.lang]="currentQuestion.item.direction === 'eu-fr' ? 'eu' : 'fr'">
            {{ currentQuestion.item.source }}
          </p>
          @if (currentQuestion.item.hint?.length) {
            <app-exercise-hint
              [lines]="currentQuestion.item.hint!"
              [open]="hintOpen()"
              (toggled)="toggleHint()"
            />
          }
          @if (feedback(); as result) {
            <p class="answer" [attr.lang]="answerLang(currentQuestion, result.answer)">
              {{ result.answer }}
            </p>
          } @else {
            <form autocomplete="off" (submit)="grade(currentQuestion.item, $event)">
              <label class="answer">
                <app-bilingual-text
                  mode="stacked"
                  class="visually-hidden"
                  eu="Erantzuna"
                  fr="Réponse"
                />
                <input
                  #answerInput
                  type="text"
                  name="exercise-answer"
                  [value]="answer()"
                  (input)="updateAnswer($event)"
                  autocomplete="off"
                />
              </label>
              <button type="submit" [disabled]="!canSubmit()">
                <app-icon name="check" />
                <app-bilingual-text mode="stacked" eu="Egiaztatu" fr="Vérifier" />
              </button>
            </form>
          }
        }
      }
      @if (feedback(); as result) {
        <app-activity-feedback [result]="result.outcome" />
        @if (currentQuestion.kind === 'image-choice' || currentQuestion.kind === 'image-write') {
          <p class="correction">
            <strong
              ><app-bilingual-text mode="stacked" eu="Erantzun zuzena" fr="Réponse attendue"
            /></strong>
            <app-bilingual-text
              mode="stacked"
              [eu]="currentQuestion.item.word.eu"
              [fr]="currentQuestion.item.word.fr"
            />
          </p>
        } @else if (result.outcome !== 'correct' && currentQuestion.kind !== 'matching') {
          <p class="correction">
            <strong
              ><app-bilingual-text mode="stacked" eu="Erantzun zuzena" fr="Réponse attendue"
            /></strong>
            <span [attr.lang]="answerLang(currentQuestion)">{{
              correctAnswer(currentQuestion)
            }}</span>
          </p>
        }
      }
    </article>
  `,
})
export class ActivityPlayer {
  readonly question = input.required<ExerciseQuestion>();
  readonly feedback = input<PracticeFeedback | null>(null);
  readonly attempted = output<ItemResponse>();
  readonly imageUrl = input<string | null>(null);
  readonly imageFailed = output<void>();
  protected readonly answer = signal('');
  protected readonly selectedWords = signal<number[]>([]);
  protected readonly wordLabels = computed(() => {
    const question = this.question();
    if (question.kind !== 'word-order') return [];
    const endings: string[] = [];
    const internal = new Set<string>();
    const internalSigns = new Set<string>();
    const terminalPunctuation = /[.!?]+(?=[\p{Pe}\p{Pf}"']*$)/u;
    for (const answer of [
      ...question.item.acceptedAnswers,
      ...(question.item.warningAnswers ?? []),
    ]) {
      const text = answer.trim();
      const ending = text.match(terminalPunctuation);
      endings.push(normalizeAnswer(text));
      const beforeEnding = ending ? text.slice(0, ending.index) : text;
      for (const token of beforeEnding.trim().split(/\s+/u)) {
        if (/^[.!?]+$/u.test(token) && !token.includes('...')) {
          for (const sign of token) internalSigns.add(sign);
        }
      }
      const tokens = text.split(/\s+/u);
      tokens.forEach((token, index) => {
        if (index !== tokens.length - 1 && terminalPunctuation.test(token)) {
          internal.add(normalizeAnswer(token));
        }
      });
    }
    return question.item.words
      .map((word) => {
        const label = word.trim();
        if (
          /^[.!?]+$/u.test(label) &&
          !label.includes('...') &&
          [...label].every((sign) => !internalSigns.has(sign))
        ) {
          return '';
        }
        const key = normalizeAnswer(label);
        const lastWord = normalizeAnswer(label.split(/\s+/u).at(-1) ?? '');
        // Preserve lexical casing and internal punctuation such as abbreviations.
        return key &&
          !internal.has(lastWord) &&
          endings.some((answer) => answer === key || answer.endsWith(` ${key}`))
          ? label.replace(terminalPunctuation, (suffix) =>
              suffix.includes('...') ? suffix.replace(/[!?]+$/u, '') : '',
            )
          : label;
      })
      .filter(Boolean);
  });
  readonly hintOpen = model(false);
  protected readonly canSubmit = () => this.answer().trim().length > 0;
  protected readonly choices = computed(() => {
    const question = this.question();
    if (question.kind !== 'multiple-choice') return [];
    const choices = [...question.item.choices];
    for (let index = choices.length - 1; index > 0; index -= 1) {
      const other = Math.floor(Math.random() * (index + 1));
      [choices[index], choices[other]] = [choices[other], choices[index]];
    }
    return choices;
  });
  protected readonly imageChoices = computed(() => {
    const question = this.question();
    if (question.kind !== 'image-choice') return [];
    const choices = [...question.item.choices];
    for (let index = choices.length - 1; index > 0; index--) {
      const other = Math.floor(Math.random() * (index + 1));
      [choices[index], choices[other]] = [choices[other], choices[index]];
    }
    return choices;
  });
  /** For each Basque expression (by position), the index of the linked French expression. */
  protected readonly links = signal<(number | null)[]>([]);
  protected readonly selection = signal<MatchingSelection>(null);
  protected readonly allLinked = computed(
    () => this.links().length > 0 && this.links().every((link) => link !== null),
  );
  protected readonly frenchOrder = computed(() => {
    const question = this.question();
    if (question.kind !== 'matching') return [];
    const order = question.item.pairs.map((_, index) => index);
    // Never show the solution as is: a sorted column would give every pair away.
    do {
      for (let index = order.length - 1; index > 0; index -= 1) {
        const other = Math.floor(Math.random() * (index + 1));
        [order[index], order[other]] = [order[other], order[index]];
      }
    } while (order.length > 1 && order.every((value, index) => value === index));
    return order;
  });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  @ViewChild('answerInput', { read: ElementRef })
  private answerInput?: ElementRef<HTMLInputElement>;
  @ViewChild('wordSubmitButton', { read: ElementRef })
  private wordSubmitButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('matchingSubmitButton', { read: ElementRef })
  private matchingSubmitButton?: ElementRef<HTMLButtonElement>;

  constructor() {
    afterNextRender(() => {
      (this.answerInput?.nativeElement ?? this.host.nativeElement).focus();
    });
    effect(() => {
      const question = this.question();
      this.feedback();
      this.answer.set('');
      this.selectedWords.set([]);
      this.selection.set(null);
      this.links.set(question.kind === 'matching' ? question.item.pairs.map(() => null) : []);
    });
    effect(() => {
      this.question();
      this.hintOpen.set(false);
    });
  }

  protected toggleHint(): void {
    this.hintOpen.update((open) => !open);
  }

  protected updateAnswer(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement) this.answer.set(target.value);
  }

  protected selectWord(wordIndex: number, words: string[], event: MouseEvent): void {
    this.selectedWords.update((indices) => [...indices, wordIndex]);
    this.answer.set(
      this.selectedWords()
        .map((index) => words[index])
        .join(' '),
    );
    if (event.detail === 0 && this.selectedWords().length === words.length) {
      afterNextRender(() => this.wordSubmitButton?.nativeElement.focus(), {
        injector: this.injector,
      });
    }
  }

  protected removeWord(wordIndex: number, words: string[]): void {
    this.selectedWords.update((indices) => indices.filter((index) => index !== wordIndex));
    this.answer.set(
      this.selectedWords()
        .map((index) => words[index])
        .join(' '),
    );
  }

  protected resetWords(): void {
    this.selectedWords.set([]);
    this.answer.set('');
  }

  protected gradeChoice(item: MultipleChoiceItem, choiceId: string): void {
    this.answer.set(choiceId);
    this.grade(item);
  }

  protected gradeImageChoice(item: ImageChoiceItem, answer: string): void {
    if (this.feedback()) return;
    this.attempted.emit({
      itemId: item.id,
      answer,
      outcome: answer === item.word.eu ? 'correct' : 'incorrect',
      attemptId: crypto.randomUUID(),
      occurredAt: Date.now(),
    });
  }

  protected isSelected(side: 'eu' | 'fr', index: number): boolean {
    const selection = this.selection();
    return selection?.side === side && selection.index === index;
  }

  /** Selecting one expression on each side links them; picking a linked one unlinks it. */
  protected pick(side: 'eu' | 'fr', index: number, event: MouseEvent): void {
    const selection = this.selection();
    if (selection?.side === side && selection.index === index) {
      this.selection.set(null);
      return;
    }
    if (!selection || selection.side === side) {
      this.links.update((links) =>
        links.map((link, euIndex) =>
          (side === 'eu' ? euIndex === index : link === index) ? null : link,
        ),
      );
      this.selection.set({ side, index });
      return;
    }
    const euIndex = side === 'eu' ? index : selection.index;
    const frIndex = side === 'fr' ? index : selection.index;
    this.links.update((links) =>
      links.map((link, position) =>
        position === euIndex ? frIndex : link === frIndex ? null : link,
      ),
    );
    this.selection.set(null);
    if (event.detail === 0 && this.allLinked()) {
      setTimeout(() => this.matchingSubmitButton?.nativeElement.focus());
    }
  }

  protected resetLinks(): void {
    this.selection.set(null);
    this.links.update((links) => links.map(() => null));
  }

  protected gradeMatching(item: MatchingItem): void {
    if (this.feedback() || !this.allLinked()) return;
    const links = this.links();
    this.attempted.emit({
      itemId: item.id,
      outcome: links.every((link, index) => link === index) ? 'correct' : 'incorrect',
      answer: JSON.stringify(links),
      attemptId: crypto.randomUUID(),
      occurredAt: Date.now(),
    });
  }

  /** Reads the links saved as the answer; unreadable answers count as unlinked. */
  protected answeredLinks(answer: string, count: number): (number | null)[] {
    let links: unknown;
    try {
      links = JSON.parse(answer);
    } catch {
      links = [];
    }
    return Array.from({ length: count }, (_, index) => {
      const link = Array.isArray(links) ? links[index] : null;
      return Number.isInteger(link) && link >= 0 && link < count ? (link as number) : null;
    });
  }

  protected grade(
    item: Exclude<ExerciseQuestion['item'], MatchingItem | ImageChoiceItem>,
    event?: Event,
  ): void {
    event?.preventDefault();
    if (this.feedback() || !this.canSubmit()) return;
    const answer = this.answer();
    const outcome =
      'correctChoiceIds' in item
        ? item.correctChoiceIds.includes(answer)
          ? 'correct'
          : 'incorrect'
        : this.question().kind === 'image-write'
          ? item.acceptedAnswers.some(
              (accepted) =>
                normalizeVocabularyAnswer(answer) === normalizeVocabularyAnswer(accepted),
            )
            ? 'correct'
            : 'incorrect'
          : gradeFreeResponse(
              answer,
              item.acceptedAnswers,
              'warningAnswers' in item ? item.warningAnswers : [],
            );
    this.attempted.emit({
      itemId: item.id,
      outcome,
      answer,
      attemptId: crypto.randomUUID(),
      occurredAt: Date.now(),
    });
  }

  protected correctAnswer(question: ExerciseQuestion): string {
    if (question.kind === 'image-choice' || question.kind === 'image-write')
      return question.item.word.eu;
    if (question.kind === 'multiple-choice') {
      return question.item.choices
        .filter(({ id }) => question.item.correctChoiceIds.includes(id))
        .map(({ text }) => text)
        .join(' / ');
    }
    if (question.kind === 'matching') return '';
    return question.item.acceptedAnswers[0] ?? '';
  }

  protected wordOrderFeedback(item: WordOrderItem, result: PracticeFeedback): string {
    const normalized = normalizeAnswer(result.answer);
    const answers =
      result.outcome === 'correct'
        ? item.acceptedAnswers
        : result.outcome === 'correct-with-warning'
          ? [...(item.warningAnswers ?? []), ...item.acceptedAnswers.map(dialectVariant)]
          : [];
    return answers.find((answer) => normalizeAnswer(answer) === normalized) ?? result.answer;
  }

  protected answerLang(question: ExerciseQuestion, answer?: string): 'eu' | 'fr' {
    if (question.kind === 'translation') return question.item.direction === 'eu-fr' ? 'fr' : 'eu';
    if (question.kind === 'multiple-choice') {
      const choice = question.item.choices.find(({ id }) =>
        answer ? id === answer : question.item.correctChoiceIds.includes(id),
      );
      return choice?.lang ?? 'eu';
    }
    return 'eu';
  }
}

function gradeFreeResponse(
  answer: string,
  acceptedAnswers: string[],
  warningAnswers: string[] = [],
): AttemptOutcome {
  const normalizedAnswer = normalizeAnswer(answer);
  const normalizedAccepted = acceptedAnswers.map(normalizeAnswer);
  if (normalizedAccepted.includes(normalizedAnswer)) return 'correct';
  if (warningAnswers.map(normalizeAnswer).includes(normalizedAnswer)) return 'correct-with-warning';
  if (normalizedAccepted.some((accepted) => dialectVariant(accepted) === normalizedAnswer)) {
    return 'correct-with-warning';
  }
  return normalizedAccepted.some((accepted) => isNearMatch(normalizedAnswer, accepted))
    ? 'almost'
    : 'incorrect';
}

function dialectVariant(answer: string): string {
  return answer.replace(/(?<![\p{L}\p{N}_])zara(?![\p{L}\p{N}_])/giu, (word) =>
    word === word.toUpperCase() ? 'ZIRA' : word[0] === 'Z' ? 'Zira' : 'zira',
  );
}

function isNearMatch(answer: string, accepted: string): boolean {
  const answerCharacters = Array.from(answer);
  const acceptedCharacters = Array.from(accepted);
  if (
    answerCharacters.length !== acceptedCharacters.length ||
    answerCharacters.length < 5 ||
    !/^\p{L}+$/u.test(answer) ||
    !/^\p{L}+$/u.test(accepted)
  ) {
    return false;
  }

  for (let index = 0; index < acceptedCharacters.length - 3; index += 1) {
    if (
      acceptedCharacters[index] === acceptedCharacters[index + 1] ||
      !/^\p{L}$/u.test(acceptedCharacters[index]) ||
      !/^\p{L}$/u.test(acceptedCharacters[index + 1]) ||
      answerCharacters[index] !== acceptedCharacters[index + 1] ||
      answerCharacters[index + 1] !== acceptedCharacters[index]
    ) {
      continue;
    }
    if (
      answerCharacters.slice(0, index).join('') === acceptedCharacters.slice(0, index).join('') &&
      answerCharacters.slice(index + 2).join('') === acceptedCharacters.slice(index + 2).join('')
    ) {
      return true;
    }
  }
  return false;
}
