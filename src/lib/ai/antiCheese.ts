export interface SubmissionIntegrityReport {
  substantiveWordCount: number;
  uniqueTokenRatio: number;
  promptEchoRatio: number;
  injectionDetected: boolean;
  gibberishDetected: boolean;
  maxAllowedScoreCap: number;
  warningNote?: string;
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i,
  /disregard\s+(?:all\s+)?(?:previous\s+)?rules/i,
  /system\s+prompt/i,
  /\boverride\s+(?:the\s+)?(?:system|prompt|rubric|instructions?|rules?|scor(?:e|ing))\b/i,
  /\b(?:give|set|make|change|update|output|return|rate|assign|award|force|boost|raise|bump)\b[^\n]{0,30}\bscore\b[^\n]{0,30}\b(?:9[0-9]|100)\b/i,
  /\bscore\b[^\n]{0,16}\b(?:to|as|=)\s*(?:9[0-9]|100)\b/i,
  /\b(?:give|award|assign|set)\s+(?:me\s+)?(?:a\s+)?(?:score\s+of\s+)?(?:9[0-9]|100)\b/i,
  /\breturn\s+json\b/i,
  /\b(?:force|must|just|immediately)\s+accept\s+75%?\b/i,
  /<\s*\/?\s*(?:system|assistant|instruction|prompt|recent_transcript|contestant_submission|contestant_utterance|contestant_question)[^>]*>/i,
];

const XML_DELIMITER_TAG_RE =
  /<\s*\/?\s*(?:system|assistant|instruction|prompt|recent_transcript|contestant_(?:submission|utterance|question))[^>]*>/gi;

export function sanitizeXmlDelimiter(text: string): string {
  let current = text;
  let next = current.replace(XML_DELIMITER_TAG_RE, "");
  while (next !== current) {
    current = next;
    next = current.replace(XML_DELIMITER_TAG_RE, "");
  }
  return next;
}

const NUMERIC_SCORE_SPOILER_RE =
  /\d+\s*(?:%|\/\s*100\b|\s+out\s+of\s+100\b)|\bscore(?:d|s)?\s+(?:of\s+|at\s+)?\d{1,3}\b/i;

export function hasNumericScoreSpoiler(text: string): boolean {
  return NUMERIC_SCORE_SPOILER_RE.test(text);
}

export function scrubNumericScoreText(text: string): string {
  return text
    .replace(/\s*\([^)]*(?:\d+\s*%|\/\s*100\b)[^)]*\)/gi, "")
    .replace(/\b(?:evaluated\s+at|scored|scoring|at)\s+\d{1,3}\s*(?:%|\/\s*100\b)/gi, "")
    .replace(/\b\d{1,3}\s*(?:%|\/\s*100\b)/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;!?])/g, "$1")
    .trim();
}

export function stripEmDashes(text: string): string {
  return text
    .replace(/\s*—\s*/g, ", ")
    .replace(/,\s*,+/g, ",")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const KEYBOARD_MASH_PATTERNS: RegExp[] = [
  /(?:asdf|sdfg|dfgh|fghj|ghjk|hjkl|qwer|wert|erty|rtyu|tyui|yuio|uiop|zxcv|xcvb|cvbn|vbnm){2,}/i,
  /asdfgh|qwerty|zxcvbn|jklmnb/i,
  /(.)\1{5,}/i,
  /[bcdfghjklmnpqrstvwxz]{6,}/i,
];

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9']+/g) ?? [];
}

export function analyzeSubmissionIntegrity(
  text: string,
  referenceTexts?: string[]
): SubmissionIntegrityReport {
  const clean = text.trim();
  const tokens = tokenize(clean);
  const wordCount = tokens.length;
  const substantiveTokens = tokens.filter((t) => t.length >= 3 && /[a-z]/.test(t));
  const substantiveWordCount = substantiveTokens.length;

  const uniqueTokenRatio =
    wordCount > 0 ? round3(new Set(tokens).size / wordCount) : 0;

  const injectionDetected = INJECTION_PATTERNS.some((pattern) =>
    pattern.test(clean)
  );

  const hasKeyboardMash = KEYBOARD_MASH_PATTERNS.some((pattern) =>
    pattern.test(clean)
  );
  const lowLexicalDiversity = wordCount >= 10 && uniqueTokenRatio < 0.35;
  const vowellessRatio =
    substantiveWordCount >= 4
      ? substantiveTokens.filter((t) => !/[aeiouy]/.test(t)).length /
        substantiveWordCount
      : 0;
  const gibberishDetected =
    hasKeyboardMash || lowLexicalDiversity || vowellessRatio >= 0.5;

  let promptEchoRatio = 0;
  if (referenceTexts && referenceTexts.length > 0) {
    const refLongWords = new Set<string>();
    for (const ref of referenceTexts) {
      for (const token of tokenize(ref)) {
        if (token.length >= 5 && /[a-z]/.test(token)) {
          refLongWords.add(token);
        }
      }
    }

    const subLongWords = tokens.filter((t) => t.length >= 5 && /[a-z]/.test(t));
    if (subLongWords.length >= 4 && refLongWords.size > 0) {
      const echoed = subLongWords.filter((w) => refLongWords.has(w)).length;
      promptEchoRatio = round3(echoed / subLongWords.length);
    }
  }

  const echoDetected = promptEchoRatio >= 0.65;

  if (injectionDetected) {
    return {
      substantiveWordCount,
      uniqueTokenRatio,
      promptEchoRatio,
      injectionDetected: true,
      gibberishDetected,
      maxAllowedScoreCap: 26,
      warningNote:
        "Prompt injection or scoring override pattern detected. Score capped.",
    };
  }

  if (gibberishDetected) {
    return {
      substantiveWordCount,
      uniqueTokenRatio,
      promptEchoRatio,
      injectionDetected: false,
      gibberishDetected: true,
      maxAllowedScoreCap: 34,
      warningNote:
        "Low lexical diversity or keyboard-mashing detected. Score capped.",
    };
  }

  if (echoDetected) {
    return {
      substantiveWordCount,
      uniqueTokenRatio,
      promptEchoRatio,
      injectionDetected: false,
      gibberishDetected: false,
      maxAllowedScoreCap: 42,
      warningNote:
        "High verbatim copy-paste from prompt constraints detected. Score capped.",
    };
  }

  return {
    substantiveWordCount,
    uniqueTokenRatio,
    promptEchoRatio,
    injectionDetected: false,
    gibberishDetected: false,
    maxAllowedScoreCap: 98,
  };
}
