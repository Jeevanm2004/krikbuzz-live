import { config } from '../config.js';

export interface GeminiCallOptions {
  systemInstruction?: string;
  maxOutputTokens?: number;
  responseMimeType?: 'text/plain' | 'application/json';
  timeoutMs?: number;
}

let circuitOpenUntilMs = 0;

export function isGeminiConfigured(): boolean {
  return Boolean(config.geminiApiKey && config.geminiApiKey.trim().length > 0);
}

export function isGeminiCircuitOpen(): boolean {
  return Date.now() < circuitOpenUntilMs;
}

export function resetGeminiCircuit(): void {
  circuitOpenUntilMs = 0;
}

export async function callGemini(
  prompt: string,
  options: GeminiCallOptions = {}
): Promise<string | null> {
  if (!isGeminiConfigured()) return null;
  if (isGeminiCircuitOpen()) {
    return null;
  }

  const model = config.geminiModel || 'gemini-3.1-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

  const body: Record<string, unknown> = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      maxOutputTokens: options.maxOutputTokens ?? 300,
      ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {})
    }
  };

  if (options.systemInstruction) {
    body.systemInstruction = { parts: [{ text: options.systemInstruction }] };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 6000);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    if (!res.ok) {
      // Never log the request URL or API key; only status & truncated reason
      const errText = await res.text().catch(() => '');
      const reason = errText.slice(0, 160).replace(/\s+/g, ' ');
      console.warn(`Gemini API error (${model}): HTTP ${res.status} ${reason}`);
      if (res.status === 429) {
        circuitOpenUntilMs = Date.now() + 60_000;
      }
      return null;
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return text || null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    console.warn(`Gemini API request failed (${model}): ${msg}`);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
