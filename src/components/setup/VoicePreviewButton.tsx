import { useCallback, useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { motionTransitionStandard } from "../../lib/motion";
import "./VoicePreviewButton.css";

type ActivePreview = {
  audio: HTMLAudioElement;
  voiceId: string;
  stop: () => void;
};

let activePreview: ActivePreview | null = null;
const playingListeners = new Set<(voiceId: string | null) => void>();

function notifyPlaying(voiceId: string | null) {
  playingListeners.forEach((listener) => listener(voiceId));
}

function stopActivePreview() {
  if (!activePreview) return;
  activePreview.stop();
  activePreview = null;
  notifyPlaying(null);
}

function playStaticPreview(voiceId: string) {
  stopActivePreview();
  const audio = new Audio(`/voices/${encodeURIComponent(voiceId)}.mp3`);
  const stop = () => {
    audio.pause();
    audio.currentTime = 0;
    audio.removeEventListener("ended", stop);
    if (activePreview?.audio === audio) {
      activePreview = null;
      notifyPlaying(null);
    }
  };

  audio.addEventListener("ended", stop);
  activePreview = { audio, voiceId, stop };
  notifyPlaying(voiceId);

  void audio.play().catch(() => {
    stop();
  });
}

export function toggleVoicePreview(voiceId: string) {
  if (activePreview?.voiceId === voiceId) {
    stopActivePreview();
    return false;
  }
  playStaticPreview(voiceId);
  return true;
}

export function stopVoicePreview() {
  stopActivePreview();
}

export function useVoicePreview() {
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);

  useEffect(() => {
    const listener = (voiceId: string | null) => setPlayingVoiceId(voiceId);
    playingListeners.add(listener);
    listener(activePreview?.voiceId ?? null);
    return () => {
      playingListeners.delete(listener);
    };
  }, []);

  const togglePreview = useCallback((voiceId: string) => {
    toggleVoicePreview(voiceId);
  }, []);

  return { playingVoiceId, togglePreview, stopPreview: stopVoicePreview };
}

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
  const { playingVoiceId, togglePreview } = useVoicePreview();
  const playing = playingVoiceId === voiceId;

  useEffect(() => {
    onPlayingChange?.(playing);
  }, [onPlayingChange, playing]);

  const onClick = (event: { stopPropagation: () => void; preventDefault: () => void }) => {
    event.stopPropagation();
    event.preventDefault();
    togglePreview(voiceId);
  };

  return (
    <motion.button
      type="button"
      className={`voice-preview${playing ? " voice-preview--on" : ""}`}
      aria-label={playing ? `Pause ${label}` : `Écouter ${label}`}
      aria-pressed={playing}
      whileTap={reduceMotion ? undefined : { scale: 0.97 }}
      transition={motionTransitionStandard(reduceMotion)}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onClick}
    >
      <span className="voice-preview__disc">
        {playing ? (
          <Pause size={15} fill="currentColor" aria-hidden />
        ) : (
          <Play size={15} fill="currentColor" aria-hidden />
        )}
      </span>
    </motion.button>
  );
}