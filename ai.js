import OpenAI from 'openai';

const MODEL = process.env.OPENAI_MODEL || 'gpt-5.6-luna';
// Set OPENAI_REASONING to an empty string for models without reasoning support.
const EFFORT = process.env.OPENAI_REASONING ?? 'low';

let client;
function getClient() {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is not set');
  client ??= new OpenAI();
  return client;
}

async function jsonCall(name, schema, system, user) {
  const params = {
    model: MODEL,
    input: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    text: { format: { type: 'json_schema', name, schema, strict: true } },
  };
  if (EFFORT) params.reasoning = { effort: EFFORT };
  const r = await getClient().responses.create(params);
  return JSON.parse(r.output_text);
}

const MEANINGS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['senses'],
  properties: {
    senses: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['pos', 'definition', 'example', 'labels'],
        properties: {
          pos: { type: 'string' },
          definition: { type: 'string' },
          example: { type: 'string' },
          labels: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
};

const MEANINGS_SYSTEM = `You are a careful lexicographer writing a learner's dictionary for teenagers living in New Zealand.
Rules:
- Write in simple English only. Never use any other language.
- Only include meanings that are genuinely in current use. Never invent meanings.
- If the term is not a real English word or phrase, return an empty list.
- Include New Zealand, Australian or British informal uses when they exist, and label them (e.g. "NZ", "informal", "slang").
- Each sense: part of speech, one definition (max 25 words), one natural example sentence (max 20 words) that uses the term, and labels (may be empty).
- Use New Zealand spelling.`;

/** Ask the model for meanings; `known` = definitions already shown (to avoid repeats). */
export async function aiMeanings(term, known = []) {
  const user = known.length
    ? `Term: "${term}"\nThese meanings are already listed:\n${known.map((k) => `- ${k}`).join('\n')}\n\nList ONLY common meanings that are missing from this list, especially New Zealand / Australian informal uses. Return an empty list if nothing important is missing.`
    : `Term: "${term}"\nList all common meanings, most frequent first.`;
  const data = await jsonCall('meanings', MEANINGS_SCHEMA, MEANINGS_SYSTEM, user);
  return (data.senses || [])
    .filter((s) => s.definition)
    .map((s) => ({
      headword: term,
      pos: s.pos,
      definition: s.definition.trim(),
      examples: s.example ? [s.example.trim()] : [],
      labels: s.labels || [],
      source: 'ai',
    }));
}

const REVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['variants'],
  properties: {
    variants: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['sentence', 'answer'],
        properties: {
          sentence: { type: 'string' },
          answer: { type: 'string' },
        },
      },
    },
  },
};

const REVIEW_SYSTEM = `You create fill-in-the-blank practice for English learners (teenagers in New Zealand). English only, New Zealand spelling.`;

export const BLANK = '_____';

// Bump when the practice material changes shape; older saved meanings are regenerated once.
// (Not bumped for removing similar words: existing sentences are still fine.)
export const MATERIAL_VERSION = 2;

/** Generate 3 cloze sentences for one saved meaning. */
export async function aiReviewMaterial({ headword, pos, definition, example }) {
  const user = `Target: "${headword}"${pos ? ` (${pos})` : ''}
Meaning to practise: "${definition}"${example ? `\nDictionary example: "${example}"` : ''}

Write 3 different natural sentences (8–20 words) that use the target in THIS meaning only, with clear context clues.
   In each sentence replace the target, in whatever form fits the grammar (e.g. "took off", "runs"), with exactly ${BLANK} (five underscores).
   Keep all words of a phrase together so one blank covers the whole target. Put the exact replaced text in "answer".`;
  const data = await jsonCall('review', REVIEW_SCHEMA, REVIEW_SYSTEM, user);

  const variants = [];
  for (const v of data.variants || []) {
    let sentence = (v.sentence || '').trim();
    const answer = (v.answer || '').trim();
    if (!answer) continue;
    if (!sentence.includes(BLANK)) {
      // Whole-word match, so "run" does not match inside "brunch".
      const esc = answer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(?<![\\p{L}\\p{N}'])${esc}(?![\\p{L}\\p{N}])`, 'iu');
      if (!re.test(sentence)) continue;
      sentence = sentence.replace(re, BLANK);
    }
    sentence = sentence.replace(/_{3,}/g, BLANK);
    if (sentence.split(BLANK).length !== 2) continue;
    variants.push({ sentence, answer });
  }
  if (!variants.length) throw new Error('AI returned no usable practice sentences');

  return { variants: variants.slice(0, 3) };
}

const IPA_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['uk', 'us'],
  properties: { uk: { type: 'string' }, us: { type: 'string' } },
};

/**
 * Last-resort IPA for a single word that no dictionary covers. The page labels the result "AI".
 * Returns { uk, us } with empty strings where the model is not confident.
 */
export async function aiIpa(word) {
  const data = await jsonCall(
    'ipa',
    IPA_SCHEMA,
    `You give dictionary-style IPA transcriptions of English words, like a learner's dictionary
(UK: standard Southern British; US: General American). Use slashes and a primary stress mark, e.g. /ˈwɔːtə/ and /ˈwɑːtər/.
This includes brand names, product names, place names and other proper nouns used in English (e.g. "Codral", "Panadol"):
give the pronunciation English speakers normally use.
Return an empty string for an accent only if the input is gibberish or you genuinely cannot tell how it is said.`,
    `Word: "${word}"`
  );
  const clean = (s) => {
    const t = String(s || '').trim();
    if (!t) return null;
    return t.startsWith('/') ? t : `/${t.replace(/^\[|\]$/g, '')}/`;
  };
  return { uk: clean(data.uk), us: clean(data.us) };
}

// Text to speech for words/phrases with no dictionary recording (played like a recording, so it works
// on iPhone in silent mode and outside a tap). Note: OpenAI lists gpt-4o-mini-tts as deprecated
// (shutdown 2027-01-06); set OPENAI_TTS_MODEL to its replacement when available. Audio already
// generated stays cached in the database.
const TTS_MODEL = process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts';
const TTS_VOICE = process.env.OPENAI_TTS_VOICE || 'marin';
export const TTS_ID = `${TTS_MODEL}/${TTS_VOICE}`;

export async function aiSpeech(text, accent) {
  const r = await getClient().audio.speech.create({
    model: TTS_MODEL,
    voice: TTS_VOICE,
    input: text,
    instructions: accent === 'uk'
      ? 'Say this English word or phrase once, clearly, at a natural dictionary pace, with a standard British (Southern English) accent. Nothing else.'
      : 'Say this English word or phrase once, clearly, at a natural dictionary pace, with a General American accent. Nothing else.',
    response_format: 'mp3',
  });
  return Buffer.from(await r.arrayBuffer());
}

const SYLL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['syllables'],
  properties: { syllables: { type: 'string' } },
};

/**
 * Split a word or phrase into written syllables with "·", keeping every letter in order,
 * e.g. "necessary" -> "nec·es·sar·y", "fender bender" -> "fen·der ben·der".
 * Returns null if the model's answer does not spell exactly the same letters.
 */
export async function aiSyllables(text) {
  const data = await jsonCall(
    'syllables',
    SYLL_SCHEMA,
    `You split English words into written syllables for spelling practice, the way a learner's dictionary
shows them (e.g. "necessary" -> "nec·es·sar·y", "beautiful" -> "beau·ti·ful"). Separate syllables with "·".
Keep spaces between words, keep hyphens and apostrophes, and never add, remove or change any letter.`,
    `Text: "${text}"`
  );
  const s = String(data.syllables || '').trim();
  return s.replace(/·/g, '') === text ? s : null;
}

const PHOTO_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['photo', 'wikipedia_title'],
  properties: { photo: { type: 'boolean' }, wikipedia_title: { type: 'string' } },
};

/**
 * Should this meaning get a real photo, and which English Wikipedia article shows it?
 * Returns { photo: boolean, title: string }.
 */
export async function aiPhotoTitle({ headword, pos, definition }) {
  const data = await jsonCall(
    'photo',
    PHOTO_SCHEMA,
    `You help an English vocabulary app for teenagers show one real photo for a word meaning.
Say photo=true only when a single real photo shows THIS meaning clearly and unmistakably:
- nouns: concrete, physical things — animals, plants, foods, objects, tools, vehicles, clothing, buildings,
  natural features, materials, body parts;
- verbs: visible physical actions or activities that a photo of someone doing it shows clearly
  (e.g. swim, juggle, knead, sew, kneel, climb, row a boat, shovel, skate).
Say photo=false for abstract ideas, mental or social actions (think, decide, achieve, deny, agree), very general
verbs (get, make, take, go), phrasal verbs and idioms, events, feelings, qualities, people's jobs or roles,
specific people, and anything where a photo would be misleading or unsuitable for teenagers.
When unsure, say photo=false: no photo is better than a confusing one.
If photo=true, give the exact title of the English Wikipedia article about THIS meaning (not another meaning of the word):
nouns, e.g. "bat" the animal -> "Bat"; "bat" used in cricket -> "Cricket bat"; "kiwi" the bird -> "Kiwi (bird)";
verbs: the article about the activity, e.g. "juggle" -> "Juggling", "knead" -> "Kneading", "row" (a boat) -> "Rowing",
"swim" -> "Swimming". Only give an article whose main picture is likely a photo of the action itself.
Otherwise give an empty title.`,
    `Word: "${headword}"${pos ? ` (${pos})` : ''}\nMeaning: "${definition}"`
  );
  const title = String(data.wikipedia_title || '').trim().slice(0, 120);
  return { photo: !!data.photo && !!title, title };
}
