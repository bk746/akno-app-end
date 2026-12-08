import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { motionTransitionStandard } from "../../lib/motion";
import "./VoicePreviewButton.css";

type ActivePreview = {
  audio: HTMLAudioElement;
  voiceId: string;
  stop: () => void;
};

let active: ActivePreview | null = null;

type VoicePreviewButtonProps = {
  voiceId: string;
  label: string;
  onPlayingChange?: (playing: boolean) => void;
};

export function VoicePreviewButton({
  voiceId,
  label,
  onPlayingChange,
}: VoicePreviewButtonProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [ending, setEnding] = useState(false);
  const endTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    onPlayingChange?.(playing);
  }, [onPlayingChange, playing]);

  useEffect(() => {
    return () => {
      if (endTimerRef.current) clearTimeout(endTimerRef.current);
      if (active?.voiceId === voiceId) {
        active.stop();
        active = null;
      }
    };
  }, [voiceId]);

  const beginEndFade = () => {
    setEnding(true);
    if (endTimerRef.current) clearTimeout(endTimerRef.current);
    endTimerRef.current = setTimeout(() => setEnding(false), 200);
  };

  const toggle = (event: { stopPropagation: () => void; preventDefault: () => void }) => {
    event.stopPropagation();
    event.preventDefault();

    const current = audioRef.current;
    if (playing && current) {
      current.pause();
      setPlaying(false);
      setProgress(0);
      beginEndFade();
      return;
    }

    if (active && active.audio !== current) {
      active.stop();
      active = null;
    }

    const audio =
      current ?? new Audio(`/voices/${encodeURIComponent(voiceId)}.mp3`);
    if (!current) {
      audioRef.current = audio;
      audio.addEventListener("timeupdate", () => {
        const ratio = audio.duration > 0 ? audio.currentTime / audio.duration : 0;
        setProgress(Math.min(1, Math.max(0, ratio)));
      });
      audio.addEventListener("ended", () => {
        setPlaying(false);
        setProgress(0);
        beginEndFade();
        if (active?.audio === audio) active = null;
      });
    }

    const stop = () => {
      audio.pause();
      audio.currentTime = 0;
      setPlaying(false);
      setProgress(0);
      beginEndFade();
    };
    active = { audio, voiceId, stop };
    setEnding(false);
    setPlaying(true);
    void audio.play().catch(() => {
      stop();
      if (active?.audio === audio) active = null;
    });
  };

  const radius = 17;
  const circ = 2 * Math.PI * radius;

  return (
    <motion.button
      type="button"
      className={`voice-preview${playing ? " voice-preview--on" : ""}${ending ? " voice-preview--ending" : ""}`}
      aria-label={playing ? `Pause ${label}` : `Écouter ${label}`}
      aria-pressed={playing}
      whileTap={reduceMotion ? undefined : { scale: 0.97 }}
      transition={motionTransitionStandard(reduceMotion)}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={toggle}
    >
      <span className="voice-preview__disc">
        {playing ? (
          <svg className="voice-preview__ring" viewBox="0 0 36 36" aria-hidden>
            <circle
              className="voice-preview__progress"
              cx="18"
              cy="18"
              r={radius}
              strokeDasharray={`${circ * progress} ${circ}`}
            />
          </svg>
        ) : null}
        {playing ? (
          <Pause size={15} fill="currentColor" aria-hidden />
        ) : (
          <Play size={15} fill="currentColor" aria-hidden />
        )}
      </span>
    </motion.button>
  );
}