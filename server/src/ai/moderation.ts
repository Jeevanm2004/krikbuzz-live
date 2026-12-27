import { callGemini, isGeminiConfigured } from './gemini.js';

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
  unavailable?: boolean;
}

const ABUSIVE_PATTERNS: RegExp[] = [
  /\b(fuck\w*|shit\w*|bitch\w*|asshole\w*|bastard\w*|dickhead\w*|motherfucker\w*|cunt\w*|whore\w*|slut\w*)\b/i,
  /\b(you\s+(are|'re|r)\s+(an?\s+)?(idiot|moron|loser|trash|scum|garbage|pathetic))\b/i,
  /\b(kill yourself|kys|i will kill|die in|shoot you|bomb the)\b/i,
  /\b(beaten?\s+up|beat\s+(you|him|her|them)|punch\s+(you|him|her|in the face)|hurt\s+you|attack\s+you|slap\s+you|break\s+your)\b/i,
  /\b(chutiya|madarchod|behenchod|bhosdike|harami|randi|gandu)\b/i,
  /\b(nigger|faggot|retard\w*|kike|spic|chink)\b/i
];

export function deterministicModeration(text: string): ModerationResult {
  const normalized = text.trim();
  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        allowed: false,
        reason: 'Message contains abusive language, profanity, or threats.'
      };
    }
  }
  return { allowed: true };
}

export async function moderateChatMessage(text: string): Promise<ModerationResult> {
  const local = deterministicModeration(text);
  if (!local.allowed) {
    return local;
  }

  if (!isGeminiConfigured()) {
    return { allowed: true };
  }

  const prompt = `Classify whether this live cricket fan chat message contains abuse, hate speech, harassment, slurs, severe profanity, threats, violence, or toxic spam.\nRespond ONLY with JSON: {"allowed": true} or {"allowed": false, "reason": "short reason"}.\n\nNormal cricket banter like "What a six!", "Come on Kohli!", "Starc is on fire", or "Tough drop" MUST be allowed.\n\nMESSAGE:\n${JSON.stringify(text)}`;

  const raw = await callGemini(prompt, {
    systemInstruction:
      'You are a strict yet fair live sports chat moderator. Allow normal sports banter; block abuse, hate, harassment, slurs, profanity, threats, and violence.',
    responseMimeType: 'application/json',
    maxOutputTokens: 100,
    timeoutMs: 9000
  });

  // Fail-closed when Gemini moderation is configured but unavailable (e.g., 429 or timeout)
  if (!raw) {
    return {
      allowed: false,
      unavailable: true,
      reason: 'AI moderation service is temporarily unavailable. Message was not posted.'
    };
  }

  try {
    const parsed = JSON.parse(raw) as { allowed?: boolean; reason?: string };
    if (parsed.allowed === false) {
      return {
        allowed: false,
        reason: parsed.reason || 'Message flagged as abusive by AI moderation.'
      };
    }
    if (parsed.allowed === true) {
      return { allowed: true };
    }
  } catch {
    // Unparseable moderation output fails closed
  }

  return {
    allowed: false,
    unavailable: true,
    reason: 'Moderation check returned an unexpected response. Message was not posted.'
  };
}
