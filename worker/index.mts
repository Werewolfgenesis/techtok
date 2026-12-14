import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FILL_POLL_MS } from "../lib/fill.ts";
import { tick as fillTick } from "./fill.mts";
import { tick as interviewTick } from "./interview.mts";

const isMain = Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let pausedLogged = false;
  for (;;) {
    try {
      const fill = await fillTick();
      const interview = await interviewTick();
      const paused = fill === "paused" && interview === "paused";
      if (paused && !pausedLogged) {
        console.log("GEMINI_API_KEY is unset. Fill and interview jobs stay queued.");
        pausedLogged = true;
      }
      if (!paused) pausedLogged = false;
      const retry = fill === "retry" || interview === "retry";
      await new Promise((resolveWait) => setTimeout(resolveWait, retry ? 20_000 : FILL_POLL_MS));
    } catch (error) {
      console.error(error);
      await new Promise((resolveWait) => setTimeout(resolveWait, FILL_POLL_MS));
    }
  }
}
