/**
 * One call to a language model. The key is a server setting and never reaches the browser.
 *
 * AI_PROVIDER  gemini, openai (any service with an OpenAI-compatible API) or mock (testing only)
 * AI_API_KEY   the key of that service
 * AI_MODEL     the model name exactly as the service lists it
 * AI_BASE_URL  only for "openai": the address before /chat/completions
 */
import { sampleReply } from './sample.js';

const TIMEOUT_MS = 50_000;

export class AiError extends Error {}

export function aiSettings(env = process.env) {
  const provider = String(env.AI_PROVIDER || '').trim().toLowerCase();
  const model = String(env.AI_MODEL || '').trim();
  const isMock = provider === 'mock';
  let problem = '';
  if (!provider) problem = 'The AI service is not set up yet. Add AI_PROVIDER, AI_API_KEY and AI_MODEL in Vercel.';
  else if (!['gemini', 'openai', 'mock'].includes(provider)) problem = 'AI_PROVIDER must be gemini or openai.';
  else if (isMock && env.VERCEL_ENV === 'production') problem = 'The sample AI service is for testing only.';
  else if (!isMock && (!env.AI_API_KEY || !model)) problem = 'AI_API_KEY or AI_MODEL is missing in Vercel.';
  else if (provider === 'openai' && !/^https:\/\//.test(env.AI_BASE_URL || '')) problem = 'AI_BASE_URL is missing in Vercel.';
  return { provider, model: isMock ? 'sample' : model, isReady: !problem, problem };
}

/** Sends the instructions and returns the JSON answer with the tokens it used. */
export async function askForJson({ system, prompt, schema, maxTokens, request }) {
  const { provider, model, isReady, problem } = aiSettings();
  if (!isReady) throw new AiError(problem);
  if (provider === 'mock') return { data: sampleReply(request), provider, model, usage: { calls: 1, input: 0, output: 0 } };

  const isGemini = provider === 'gemini';
  const url = isGemini
    ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
    : `${process.env.AI_BASE_URL.replace(/\/+$/, '')}/chat/completions`;
  const headers = isGemini
    ? { 'x-goog-api-key': process.env.AI_API_KEY }
    : { Authorization: `Bearer ${process.env.AI_API_KEY}` };
  const body = isGemini
    ? {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: schema, maxOutputTokens: maxTokens }
      }
    : {
        model,
        messages: [
          { role: 'system', content: `${system}\nReply with JSON only, in this shape: ${JSON.stringify(schema)}` },
          { role: 'user', content: prompt }
        ],
        response_format: { type: 'json_object' },
        max_tokens: maxTokens
      };

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch {
    throw new AiError('The AI service did not answer in time. Ask for fewer questions or try again.');
  }
  const reply = await response.json().catch(() => null);
  if (!response.ok) {
    // The service's own text can repeat parts of the request, so only the status is passed on.
    console.warn(`[ai] ${provider} answered HTTP ${response.status}`);
    throw new AiError(
      response.status === 429
        ? 'The AI service has reached its limit. Please try again later.'
        : response.status === 401 || response.status === 403
          ? 'The AI service did not accept the key. Check AI_API_KEY in Vercel.'
          : response.status === 404
            ? 'The AI service does not know this model. Check AI_MODEL in Vercel.'
            : `The AI service answered with an error (${response.status}).`
    );
  }
  const text = isGemini
    ? (reply?.candidates?.[0]?.content?.parts || []).filter(part => !part.thought).map(part => part.text || '').join('')
    : reply?.choices?.[0]?.message?.content || '';
  const usage = isGemini
    ? {
        calls: 1,
        input: reply?.usageMetadata?.promptTokenCount || 0,
        output: (reply?.usageMetadata?.candidatesTokenCount || 0) + (reply?.usageMetadata?.thoughtsTokenCount || 0)
      }
    : { calls: 1, input: reply?.usage?.prompt_tokens || 0, output: reply?.usage?.completion_tokens || 0 };
  try {
    return { data: JSON.parse(text.replace(/^\s*```(?:json)?|```\s*$/g, '')), provider, model, usage };
  } catch {
    // The tokens were spent, so the history has to show them.
    throw Object.assign(new AiError('The AI service sent an incomplete answer. Ask for fewer questions or try again.'), { usage, provider, model });
  }
}
