/**
 * The AI apps "Ask AI" can hand selected words to. Android only lets Celestial see whether an app
 * is installed when the app's package is listed in app.json (plugins → withAppQueries): keep the
 * two lists the same.
 */
export type AiApp = { key: string; name: string; pkg: string };

export const AI_APPS: AiApp[] = [
  { key: 'claude', name: 'Claude', pkg: 'com.anthropic.claude' },
  { key: 'chatgpt', name: 'ChatGPT', pkg: 'com.openai.chatgpt' },
  { key: 'gemini', name: 'Gemini', pkg: 'com.google.android.apps.bard' },
  { key: 'perplexity', name: 'Perplexity', pkg: 'ai.perplexity.app.android' },
];

export const playStoreApp = (pkg: string) => `market://details?id=${pkg}`;
export const playStoreWeb = (pkg: string) => `https://play.google.com/store/apps/details?id=${pkg}`;

/** Installed apps first, the rest in their usual order; the one used last leads its group. */
export function orderApps(apps: AiApp[], installed: (pkg: string) => boolean, lastUsed: string | null): AiApp[] {
  const rank = (a: AiApp) => (installed(a.pkg) ? 0 : 2) + (a.key === lastUsed ? 0 : 1);
  return apps
    .map((a, i) => ({ a, i }))
    .sort((x, y) => rank(x.a) - rank(y.a) || x.i - y.i)
    .map((x) => x.a);
}
