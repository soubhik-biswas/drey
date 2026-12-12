"use client";

import { paintFolderArt, paintPileArt } from "@/client/organise/start-art";
import type { Theme } from "@/client/organise/stage";
import { Art } from "./Art";
import type { Organiser } from "./useOrganiser";

const when = (t: number) => {
  const d = new Date(t);
  const day = d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${day} · ${time}`;
};

export function StartView({ o, theme }: { o: Organiser; theme: Theme }) {
  const earlier = o.previous;
  return (
    <section className="so-start" aria-labelledby="so-h1">
      <h1 id="so-h1" className="so-h1" aria-label="Tidy any folder.">
        Tidy any{" "}
        <span className="so-hl">
          <span className="so-hl-bg" aria-hidden="true" />
          folder
        </span>
        .
      </h1>
      <div className="so-choices">
        <button type="button" className="so-choice" data-so="choose" data-primary={o.canPick} aria-disabled={!o.canPick} onClick={() => o.canPick && void o.choose()}>
          <Art paint={paintFolderArt} theme={theme} />
          <span>{o.canPick ? "Choose a folder" : "Folders need Chrome or Edge on a computer"}</span>
        </button>
        <button type="button" className="so-choice" data-so="sample" data-primary={!o.canPick} onClick={() => void o.sample()}>
          <Art paint={paintPileArt} theme={theme} />
          <span>Try with sample photos</span>
        </button>
      </div>
      <p className="so-quiet">Runs in your browser · nothing is uploaded · one click undoes it</p>
      {o.message && (
        <p className="so-msg" role="alert">
          {o.message}
        </p>
      )}
      {earlier && (
        <p className="so-earlier">
          <span>
            “{earlier.source.name}” was tidied on {when(earlier.finished ?? earlier.created)}.
          </span>
          <button type="button" className="so-link" data-so="undo-earlier" onClick={() => void o.undoPrevious()}>
            {earlier.intent?.copy ? "Remove the copies" : "Put everything back"}
          </button>
        </p>
      )}
    </section>
  );
}
