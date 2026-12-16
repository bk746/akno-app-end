/* Intro · copie fidèle du bot réceptionniste (BotHeader/ReceptionBot, verrouillé : non modifié), avec un
   regard et un clignement pilotés par CSS pour l'écran de lancement. Même sphère, mêmes dégradés, mêmes yeux. */
import type { CSSProperties } from "react";
import "../../components/BotHeader/ReceptionBot.css";

const P = ["#ECECEF", "#FFFFFF", "#CFCFD6", "#E6CEF6", "#F8DFC4"];

export function IntroBot({ size }: { size: number }) {
  const v = {
    width: size,
    height: size,
    "--o0": P[0],
    "--o1": P[1],
    "--o2": P[2],
    "--o3": P[3],
    "--o4": P[4],
    "--od": "-4s",
    "--os": `${Math.max(1, size * 0.06)}px`,
    "--oa": ".32",
  } as CSSProperties;
  return (
    <span aria-hidden className="orb intro-bot" style={v}>
      <span className="orb-in"><span className="orb-rot"><i /><i /><i /><i /></span></span>
      <span className="orb-sh" />
      <svg viewBox="0 0 267 267" width={size} height={size} className="orb-ey">
        <g className="intro-bot__look">
          <g className="intro-bot__eyes">
            <ellipse cx={109} cy={117} rx={14.5} ry={31} fill="#000" />
            <ellipse cx={165} cy={117} rx={14.5} ry={31} fill="#000" />
          </g>
        </g>
      </svg>
    </span>
  );
}
