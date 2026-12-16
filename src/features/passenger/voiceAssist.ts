export interface VoiceRecognitionResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

export interface VoiceRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: VoiceRecognitionResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

export type VoiceRecognitionConstructor = new () => VoiceRecognitionLike;

interface VoiceWindow extends Window {
  SpeechRecognition?: VoiceRecognitionConstructor;
  webkitSpeechRecognition?: VoiceRecognitionConstructor;
}

export function getVoiceRecognitionConstructor():
  | VoiceRecognitionConstructor
  | undefined {
  if (typeof window === 'undefined') return undefined;
  const browserWindow = window as VoiceWindow;
  return browserWindow.SpeechRecognition ?? browserWindow.webkitSpeechRecognition;
}

export function speakPassengerText(
  text: string,
  language: string,
  onEnd: () => void,
  onError: () => void,
): boolean {
  if (
    typeof window === 'undefined' ||
    !window.speechSynthesis ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    return false;
  }

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = language;
  utterance.onend = onEnd;
  utterance.onerror = onError;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopPassengerSpeech(): void {
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
}

export function speechLanguage(localeCode?: string): string {
  const code = localeCode?.trim().toLowerCase().split('-')[0];
  if (code === 'sw') return 'sw-KE';
  if (code === 'lg') return 'lg-UG';
  return code || 'en';
}
