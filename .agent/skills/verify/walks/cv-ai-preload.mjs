// For walks/cv-ai.mjs only: loaded into the local server with NODE_OPTIONS (its header has the command). The pre-call CV may come only from GHL's own hosts over https, so a loopback
// stub cannot serve it. This sends the two addresses the walk uses to its stub: the dead GHL port of dev-no-key.sh, and one made-up file link. Nothing in the app reads this file.
const STUB = process.env.CV_AI_LOCAL_ORIGIN, real = globalThis.fetch;
const TO = [["http://127.0.0.1:9/", `${STUB}/ghl/`], ["https://storage.googleapis.com/msgsndr/fxp-verify/", `${STUB}/file/`]];
if (STUB) globalThis.fetch = (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url, found = TO.find(([from]) => url.startsWith(from));
  return found ? real(found[1] + url.slice(found[0].length), init) : real(input, init);
};
