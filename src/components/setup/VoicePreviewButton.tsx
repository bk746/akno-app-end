import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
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
};

export function VoicePreviewButton({ voiceId, label }: VoicePreviewButtonProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    return () => {
      if (active?.voiceId === voiceId) {
        active.stop();
        active = null;
      }
    };
  }, [voiceId]);

  const toggle = (event: { stopPropagation: () => void; preventDefault: () => void }) => {
    event.stopPropagation();
    event.preventDefault();

    const current = audioRef.current;
    if (playing && current) {
      current.pause();
      setPlaying(false);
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
        if (active?.audio === audio) active = null;
      });
    }

    const stop = () => {
      audio.pause();
      audio.currentTime = 0;
      setPlaying(false);
      setProgress(0);
    };
    active = { audio, voiceId, stop };
    setPlaying(true);
    void audio.play().catch(() => {
      stop();
      if (active?.audio === audio) active = null;
    });
  };

  const radius = 18;
  const circ = 2 * Math.PI * radius;

  return (
    <button
      type="button"
      className={`voice-preview${playing ? " voice-preview--on" : ""}`}
      aria-label={playing ? `Pause ${label}` : `Écouter ${label}`}
      aria-pressed={playing}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={toggle}
    >
      <svg className="voice-preview__ring" viewBox="0 0 44 44" aria-hidden>
        <circle className="voice-preview__track" cx="22" cy="22" r={radius} />
        <circle
          className="voice-preview__progress"
          cx="22"
          cy="22"
          r={radius}
          strokeDasharray={`${circ * progress} ${circ}`}
        />
      </svg>
      {playing ? (
        <Pause size={16} fill="currentColor" aria-hidden />
      ) : (
        <Play size={16} fill="currentColor" aria-hidden />
      )}
    </button>
  );
}
