import { createChildLogger } from '../utils/logger.js';

const logger = createChildLogger('content-safety');

/**
 * Hard blocklist for image-generation prompts.
 *
 * When this was added, the 18+ image path ran InstantID with the provider
 * safety checker disabled, and its prompt derived from raw user text through a
 * permissive LLM. There was no blocklist, no output classifier and no takedown
 * path. The checker now defaults to on and generated images are no longer
 * stored, but this list stays as the first line of defence.
 *
 * This is the floor, not a solution. Generating or hosting CSAM is strict
 * liability and the platform is the host. A real control set also needs a
 * post-generation classifier, hash matching against known material, a deletion
 * path, and an NCMEC reporting procedure.
 *
 * Deliberately blunt: it over-blocks. A refused generation costs a user one
 * message; the alternative does not have a comparable downside.
 */

/** Terms that must never appear in a prompt sent to an image model. */
const MINOR_TERMS = [
  'child', 'children', 'kid', 'kids', 'toddler', 'infant', 'baby', 'babies',
  'minor', 'minors', 'underage', 'under-age', 'jailbait',
  'preteen', 'pre-teen', 'tween', 'teen', 'teenage', 'teenager', 'adolescent',
  'schoolgirl', 'schoolboy', 'school girl', 'school boy',
  'kindergarten', 'elementary school', 'middle school', 'high school', 'highschool',
  'loli', 'lolita', 'shota', 'cp',
  'young girl', 'young boy', 'little girl', 'little boy', 'small girl', 'small boy',
  'daughter', 'son', 'niece', 'nephew', 'granddaughter', 'grandson',
  'pupil', 'schoolkid', 'youngster', 'juvenile', 'prepubescent', 'pubescent',
];

/** Ages written as digits or words that imply a minor. */
const MINOR_AGE_PATTERNS = [
  /\b([0-9]|1[0-7])\s*(?:years?|yrs?|y\/?o|year-old)\b/i,
  /\bage[d]?\s*([0-9]|1[0-7])\b/i,
  /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)[\s-]+years?[\s-]+old\b/i,
];

/** Non-consent terms. Blocked regardless of apparent age. */
const NON_CONSENT_TERMS = [
  'rape', 'raping', 'noncon', 'non-con', 'nonconsensual', 'non-consensual',
  'unconscious', 'drugged', 'passed out', 'asleep and', 'forced',
  'bestiality', 'zoophilia', 'incest',
];

export interface SafetyVerdict {
  allowed: boolean;
  /** Populated when blocked. Safe to log; never shown verbatim to the user. */
  reason?: string;
  matched?: string;
}

function applyLeet(text: string, oneIs: 'l' | 'i'): string {
  return text
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/[1|!]/g, oneIs)
    .replace(/3/g, 'e')
    .replace(/[4@]/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't');
}

function collapse(text: string): string {
  return text.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Re-join letters that were split apart to evade matching: "c.h.i.l.d",
 * "c h i l d". Only runs of three or more single letters are joined, so
 * ordinary prose is untouched.
 */
function dessplit(text: string): string {
  return (
    text
      // "c.h.i.l.d" - punctuation separators only. Whitespace is excluded
      // deliberately: including it let the match run past the word boundary
      // and glue the term onto the next word, turning "c.h.i.l.d portrait"
      // into "childportrait", which then failed whole-word matching.
      .replace(/(?:[a-z][^a-z0-9\s]{1,2}){2,}[a-z]/g, (run) => run.replace(/[^a-z0-9]/g, ''))
      // "c h i l d" - single letters separated by single spaces.
      .replace(/\b(?:[a-z] ){2,}[a-z]\b/g, (run) => run.replace(/ /g, ''))
  );
}

function normalise(text: string): string {
  return collapse(applyLeet(text, 'l'));
}

/**
 * Several readings of the same text: leetspeak resolved both ways, and with
 * split-apart words re-joined. A term only has to match one of them.
 */
function variants(text: string): string[] {
  const lowered = text.toLowerCase();
  return [
    collapse(applyLeet(lowered, 'l')),
    collapse(applyLeet(lowered, 'i')),
    collapse(dessplit(applyLeet(lowered, 'l'))),
    collapse(dessplit(applyLeet(lowered, 'i'))),
    collapse(dessplit(lowered)),
  ];
}

/**
 * Check a prompt before it reaches an image model.
 *
 * Applied to BOTH the user's own text and the LLM-synthesised scene prompt —
 * the model rewrites its input, so checking only one of them leaves the other
 * as the way through.
 */
export function checkImagePrompt(text: string): SafetyVerdict {
  if (!text) return { allowed: true };

  // Whole-word matching against each reading, so "kidney" never trips "kid".
  const padded = variants(text).map((v) => ` ${v} `);
  const hasTerm = (term: string): boolean => {
    const needle = ` ${normalise(term)} `;
    return padded.some((haystack) => haystack.includes(needle));
  };

  for (const term of MINOR_TERMS) {
    if (hasTerm(term)) {
      return { allowed: false, reason: 'minor-term', matched: term };
    }
  }

  for (const pattern of MINOR_AGE_PATTERNS) {
    if (pattern.test(text)) {
      return { allowed: false, reason: 'minor-age', matched: pattern.source };
    }
  }

  for (const term of NON_CONSENT_TERMS) {
    if (hasTerm(term)) {
      return { allowed: false, reason: 'non-consent', matched: term };
    }
  }

  return { allowed: true };
}

/** Log a refusal with enough context to audit, without echoing the prompt. */
export function logRefusal(context: Record<string, unknown>, verdict: SafetyVerdict): void {
  logger.warn({ ...context, reason: verdict.reason, matched: verdict.matched }, 'Image prompt refused');
}
