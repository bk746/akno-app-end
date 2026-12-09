import { useCallback, useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { api } from "../../lib/accountApi";
import { motionTransitionStandard } from "../../lib/motion";
import "./VoicePreviewButton.css";

type ActivePreview = {
  audio: HTMLAudioElement;
  voiceId: string;
  stop: () => void;
};

/** Voix acceptées par l’action voice_preview (api/account.ts). */
const TTS_PREVIEW_VOICES = new Set([
  "altair",
  "ara",
  "atlas",
  "aurora",
  "carina",
  "castor",
  "celeste",
  "cosmo",
  "eve",
  "helios",
  "helix",
  "iris",
  "kepler",
  "leo",
  "liora",
  "lumen",
  "luna",
  "lux",
  "naksh",
  "orion",
  "perseus",
  "rex",
  "rigel",
  "sal",
  "sirius",
  "ursa",
  "zagan",
  "zenith",
  "3ixfadarbuwy",
]);

const previewCache = new Map<string, string>();
let activePreview: ActivePreview | null = null;
let previewRequestId = 0;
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

function cacheKey(voiceId: string, text: string) {
  return `${voiceId}\u0000${text}`;
}

function apiVoiceId(voiceId: string): string | null {
  const normalized = voiceId.toLowerCase();
  if (TTS_PREVIEW_VOICES.has(normalized)) return normalized;
  return null;
}

function playAudioSource(voiceId: string, src: string) {
  const audio = new Audio(src);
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

function startStaticPreview(voiceId: string) {
  stopActivePreview();
  playAudioSource(voiceId, `/voices/${encodeURIComponent(voiceId)}.mp3`);
}

function decodePreviewAudio(mime: string, audioB64: string) {
  const bin = atob(audioB64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: mime || "audio/mpeg" });
  return URL.createObjectURL(blob);
}

async function startMessagePreview(voiceId: string, welcomeText: string) {
  const text = welcomeText.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
  const ttsVoice = apiVoiceId(voiceId);
  if (text.length < 4 || !ttsVoice) {
    startStaticPreview(voiceId);
    return;
  }

  const key = cacheKey(voiceId, text);
  const cached = previewCache.get(key);
  if (cached) {
    stopActivePreview();
    playAudioSource(voiceId, cached);
    return;
  }

  const requestId = ++previewRequestId;
  stopActivePreview();
  notifyPlaying(voiceId);

  const res = await api("/api/account", {
    action: "voice_preview",
    voice: ttsVoice,
    text,
  });

  if (requestId !== previewRequestId) return;

  if (
    res.ok &&
    typeof res.audio === "string" &&
    res.audio.length > 0
  ) {
    const mime = typeof res.mime === "string" ? res.mime : "audio/mpeg";
    const url = decodePreviewAudio(mime, res.audio);
    previewCache.set(key, url);
    playAudioSource(voiceId, url);
    return;
  }

  notifyPlaying(null);
  startStaticPreview(voiceId);
}

export function toggleVoicePreview(voiceId: string, welcomeText?: string) {
  if (activePreview?.voiceId === voiceId) {
    stopActivePreview();
    return false;
  }
  const text = welcomeText?.trim() ?? "";
  if (text.length >= 4) {
    void startMessagePreview(voiceId, text);
  } else {
    startStaticPreview(voiceId);
  }
  return true;
}

export function stopVoicePreview() {
  previewRequestId += 1;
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

  const togglePreview = useCallback((voiceId: string, welcomeText?: string) => {
    toggleVoicePreview(voiceId, welcomeText);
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