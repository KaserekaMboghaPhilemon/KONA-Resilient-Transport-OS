export interface PassengerAudioCopy {
  title: string;
  description: string;
  readoutOn: string;
  readoutOff: string;
  readSummary: string;
  speakPickupDestination: string;
  pickupTarget: string;
  destinationTarget: string;
  idle: string;
  listening: string;
  captured: string;
  fallback: string;
  summaryUnavailable: string;
  speechUnavailable: string;
  offlineFallback: string;
  transcriptLabel: string;
  voiceInputLabel: string;
}

const PASSENGER_AUDIO_BUNDLES: Readonly<Record<string, PassengerAudioCopy>> = {
  en: {
    title: 'Audio / Voice Assist',
    description: 'Listen to your trip details or speak a pickup and destination.',
    readoutOn: 'Voice Readout: On',
    readoutOff: 'Voice Readout: Off',
    readSummary: 'Read Trip Summary',
    speakPickupDestination: 'Speak Pickup / Destination',
    pickupTarget: 'Pickup',
    destinationTarget: 'Destination',
    idle: 'Idle',
    listening: 'Listening',
    captured: 'Captured',
    fallback: 'Text / SMS fallback',
    summaryUnavailable: 'Add pickup and destination to hear a trip summary.',
    speechUnavailable: 'Speech output is unavailable. Read the transcript below.',
    offlineFallback:
      'Voice input is unavailable on this device or offline. Type your locations or use USSD *384*88# / SMS fallback.',
    transcriptLabel: 'Audio / Voice Status & Transcript',
    voiceInputLabel: 'Voice input status',
  },
  sw: {
    title: 'Msaada wa Sauti',
    description: 'Sikiliza maelezo ya safari au sema mahali pa kuchukuliwa na unakoenda.',
    readoutOn: 'Usomaji wa sauti: Umewashwa',
    readoutOff: 'Usomaji wa sauti: Umezimwa',
    readSummary: 'Soma Muhtasari wa Safari',
    speakPickupDestination: 'Sema Mahali pa Kuchukuliwa / Unakoenda',
    pickupTarget: 'Mahali pa kuchukuliwa',
    destinationTarget: 'Unakoenda',
    idle: 'Tayari',
    listening: 'Inasikiliza',
    captured: 'Imerekodiwa',
    fallback: 'Mbadala wa maandishi / SMS',
    summaryUnavailable: 'Weka mahali pa kuanzia na unakoenda ili kusikia muhtasari.',
    speechUnavailable: 'Usomaji wa sauti haupatikani. Soma maandishi hapa chini.',
    offlineFallback:
      'Sauti haipatikani kwenye kifaa hiki au bila mtandao. Andika maeneo au tumia USSD *384*88# / SMS.',
    transcriptLabel: 'Hali ya Sauti na Maandishi',
    voiceInputLabel: 'Hali ya kuingiza sauti',
  },
  lg: {
    title: 'Obuyambi bw’Eddoboozi',
    description: 'Wuliriza ebikwata ku lugendo oba yogera we bakutwala n’ew’ogenda.',
    readoutOn: 'Okusoma mu ddoboozi: Kukole',
    readoutOff: 'Okusoma mu ddoboozi: Tekikole',
    readSummary: 'Soma Ebikwata ku Lugendo',
    speakPickupDestination: 'Yogera We Bakutwala / Ew’Ogenda',
    pickupTarget: 'We bakutwala',
    destinationTarget: 'Ew’ogenda',
    idle: 'Wetegefu',
    listening: 'Mpuliriza',
    captured: 'Biwuliddwa',
    fallback: 'Eky’okuwandiika / SMS',
    summaryUnavailable: 'Wandiika we bakutwala n’ew’ogenda okuwulira mu bufunze.',
    speechUnavailable: 'Okusoma mu ddoboozi tekuliwo. Soma ebigambo wansi.',
    offlineFallback:
      'Eddoboozi teririwo ku kyuma kino oba nga tolina yintaneeti. Wandiika oba kozesa USSD *384*88# / SMS.',
    transcriptLabel: 'Embeera y’Eddoboozi n’Ebigambo',
    voiceInputLabel: 'Embeera y’okuyingiza eddoboozi',
  },
};

export function getPassengerAudioCopy(localeCode?: string): PassengerAudioCopy {
  const code = localeCode?.trim().toLowerCase().split('-')[0] ?? 'en';
  return PASSENGER_AUDIO_BUNDLES[code] ?? PASSENGER_AUDIO_BUNDLES.en;
}
