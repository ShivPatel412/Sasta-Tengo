import { z } from 'zod';
import { HttpError } from './db.mjs';
import { limitedText } from './github-import.mjs';

const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(5000)
}).strict();

const conversation = z.array(messageSchema).min(1).max(24).superRefine((turns, ctx) => {
  if (turns.some((turn, i) => turn.role !== (i % 2 ? 'assistant' : 'user'))) {
    ctx.addIssue({code:'custom',message:'Messages must alternate between you and the assistant.'});
  }
});

const notesSchema = z.object({
  title: z.string().trim().min(1).max(255),
  notes: z.string().trim().min(1).max(12000)
});

export function ideaChatAvailable(env = process.env) {
  return Boolean(env.OPENAI_API_KEY && env.OPENAI_IDEA_MODEL);
}

export async function ideaChat(messages, summarize, {env = process.env, send = fetch} = {}) {
  const turns = conversation.parse(messages);
  if (!ideaChatAvailable(env)) throw new HttpError(503, 'In-dashboard chat is unavailable. Open ChatGPT and import your conversation.');
  if (!summarize && (turns.length >= 24 || turns.at(-1).role !== 'user')) {
    throw new HttpError(422, 'Send a new message or save these notes to a folder.');
  }
  const instruction = summarize
    ? 'Write a concise idea title and useful notes based on this conversation. Include decisions, next steps, and open questions where relevant. Return a JSON object with string fields title and notes.'
    : 'Help the user develop their idea. Keep replies concise and give practical next steps. Ask clarifying questions when useful.';
  try {
    const response = await send('https://api.openai.com/v1/chat/completions', {
      method:'POST', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(25000),
      headers:{Authorization:`Bearer ${env.OPENAI_API_KEY}`,'Content-Type':'application/json'},
      body:JSON.stringify({model:env.OPENAI_IDEA_MODEL,store:false,max_completion_tokens:3000,
        messages:[{role:'system',content:instruction},...turns],
        ...(summarize ? {response_format:{type:'json_object'}} : {})})
    });
    if (!response.ok) { await response.body?.cancel(); throw new Error(); }
    const data = JSON.parse(await limitedText(response, 96000));
    const content = data.choices?.[0]?.message?.content;
    if (summarize) return notesSchema.parse(JSON.parse(content));
    return messageSchema.parse({role:'assistant',content});
  } catch {
    throw new HttpError(502, 'The AI reply could not be completed. Try again.');
  }
}
