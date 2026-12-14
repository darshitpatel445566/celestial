/**
 * The last try at a link box's preview: the page opened in a hidden web view, for sites that build
 * their pages in JavaScript or make a plain request wait behind a check. One page at a time, only
 * while there is one to read; links to apps and other schemes are not followed.
 */
import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { create } from 'zustand';

import { looksBlocked, parseMeta, type PageMeta } from './linkMeta';

export const PHONE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

type Job = { id: number; url: string; done: (m: PageMeta | null) => void };

const useJob = create<{ job: Job | null }>(() => ({ job: null }));
const queue: Job[] = [];
let seq = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

function next() {
  if (useJob.getState().job) return;
  const job = queue.shift() ?? null;
  useJob.setState({ job });
  if (!job) return;
  // A page that hasn't shown a title in 15 seconds isn't going to.
  timer = setTimeout(() => finish(null), 15_000);
}

function finish(m: PageMeta | null) {
  const job = useJob.getState().job;
  if (timer) clearTimeout(timer);
  timer = null;
  useJob.setState({ job: null });
  job?.done(m);
  next();
}

/** Reads a page the way a browser shows it (null when it can't). */
export function peekPage(url: string): Promise<PageMeta | null> {
  return new Promise((resolve) => {
    queue.push({ id: ++seq, url, done: resolve });
    next();
  });
}

// Sent a moment after each page finishes loading (a page behind a check loads again once through).
const READ = `(function(){setTimeout(function(){try{window.ReactNativeWebView.postMessage(JSON.stringify({u:location.href,h:document.documentElement.outerHTML.slice(0,1500000)}))}catch(e){}},1800)})();true;`;

function onMessage(e: WebViewMessageEvent) {
  try {
    const m = JSON.parse(e.nativeEvent.data) as { u: string; h: string };
    const meta = parseMeta(m.h, m.u);
    // A check page ("Just a moment…") waits for the page it lets through.
    if (meta.title && !looksBlocked(meta.title)) finish(meta);
  } catch {
    // Not ours.
  }
}

/** In the root layout: the hidden page, only while a link is being read. */
export function LinkPeekHost() {
  const job = useJob((s) => s.job);
  if (!job) return null;
  return (
    <View style={s.hidden} pointerEvents="none">
      <WebView
        key={job.id}
        source={{ uri: job.url }}
        userAgent={PHONE_UA}
        injectedJavaScript={READ}
        onMessage={onMessage}
        onShouldStartLoadWithRequest={(r) => /^https?:/i.test(r.url)}
        onError={() => finish(null)}
        onHttpError={(e) => {
          if (e.nativeEvent.statusCode >= 400 && e.nativeEvent.statusCode !== 403 && e.nativeEvent.statusCode !== 503) finish(null);
        }}
        javaScriptEnabled
        javaScriptCanOpenWindowsAutomatically={false}
        setSupportMultipleWindows={false}
        mediaPlaybackRequiresUserAction
        allowsInlineMediaPlayback={false}
        style={s.web}
      />
    </View>
  );
}

const s = StyleSheet.create({
  hidden: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0, overflow: 'hidden' },
  web: { width: 360, height: 640, backgroundColor: 'transparent' },
});
