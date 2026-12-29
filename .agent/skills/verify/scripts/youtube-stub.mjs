// A stand-in for YouTube's embed player (IFrame Player API), for the walks that put YouTube links in clip rows (#877). It answers as the real player did on 30 Dec 2026.
/**
 * Every page of `context` gets the stub in place of https://www.youtube.com/iframe_api. `answers`: video id to `{ seconds }`, `{ live: true }`, `{ error: 100 | 101 | 150 | ... }` or `{ silent: true }`;
 * `fallback` answers for any other id. Change one while the page is open with `answer(page, id, value)`. Returns the ids that were asked for, in order.
 */
export async function stubYoutube(context, answers = {}, { fallback = { error: 150 }, readyMs = 60 } = {}) {
  const asked = [];
  await context.exposeFunction("fxpYoutubeAsked", id => { asked.push(id); });
  await context.route("https://www.youtube.com/iframe_api", route => route.fulfill({ contentType: "text/javascript", body: `(() => {
    const answers = window.fxpYoutube = ${JSON.stringify(answers)};
    class Player {
      constructor(slot, options) {
        window.fxpYoutubeAsked(options.videoId);
        this.answer = () => answers[options.videoId] ?? ${JSON.stringify(fallback)};
        if (!this.answer().silent) setTimeout(() => { options.events.onReady({ target: this }); if (this.answer().error) options.events.onError({ data: this.answer().error }); }, ${readyMs});
      }
      getDuration() { const { live, seconds = 0 } = this.answer(); return live ? (this.playing ? 36409.5 : 0) : seconds; }
      getVideoData() { return { isLive: Boolean(this.answer().live && this.playing) }; }
      mute() {} playVideo() { this.playing = true; } destroy() {}
    }
    window.YT = { Player }; window.onYouTubeIframeAPIReady();
  })();` }));
  return asked;
}
export const answer = (page, id, value) => page.evaluate(([video, next]) => { window.fxpYoutube[video] = next; }, [id, value]);
