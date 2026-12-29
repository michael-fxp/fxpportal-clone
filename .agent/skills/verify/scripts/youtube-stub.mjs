// A stand-in for YouTube's embed frame, for the walks that put YouTube links in clip rows (#877). It answers as the real one did on 30 Dec 2026, with nothing played.
/**
 * Every page of `context` gets the stub in place of https://www.youtube-nocookie.com/embed/<id>. `answers`: video id to `{ seconds }`, `{ seconds, turnsLive: true }` (live only in the second answer), `{ seconds, grows: 1 }` (longer with each answer), `{ live: true }`, `{ error: 100 | 101 | 150 | ... }` or
 * `{ silent: true }`, read when a frame opens, so an answer changed later counts for the next try; `fallback` answers for any other id.
 * Returns the ids that were asked for, in order. Its `said` holds the names of the commands the portal sent to the frames.
 */
export async function stubYoutube(context, answers = {}, { fallback = { error: 150 }, readyMs = 60 } = {}) {
  const asked = Object.assign([], { said: new Set() });
  await context.exposeFunction("fxpYoutubeSaid", name => { asked.said.add(name); });
  await context.route("https://www.youtube-nocookie.com/embed/**", route => {
    const id = new URL(route.request().url()).pathname.split("/").pop(), answer = answers[id] ?? fallback;
    asked.push(id);
    return route.fulfill({ contentType: "text/html", body: `<!doctype html><script>(() => {
      const { seconds = 0, error, silent, turnsLive = false, grows = 0 } = ${JSON.stringify(answer)}, videoData = { video_id: ${JSON.stringify(id)}, isLive: false };
      let parent, greeted = false, cues = 0;
      const say = message => parent.postMessage(JSON.stringify(message), "*");
      addEventListener("message", event => {
        const message = JSON.parse(event.data); parent = event.source; window.fxpYoutubeSaid(message.func ?? message.event);
        if (silent) return;
        if (message.func) {
          // As the real player: its state at once, then not started, then loaded again.
          const again = { duration: seconds + grows * ++cues, videoData: { ...videoData, isLive: turnsLive } };
          for (const playerState of [5, -1, 5]) say({ event: "infoDelivery", info: { ...again, playerState } });
          return;
        }
        if (greeted) return;
        greeted = true;
        setTimeout(() => {
          say({ event: "initialDelivery", info: { duration: error ? 0 : seconds, playerState: error ? -1 : 5, videoData } }); say({ event: "onReady" });
          if (error) say({ event: "onError", info: error });
        }, ${readyMs});
      });
    })()</script>` });
  });
  return asked;
}
