import type { PassengerHubBookingInput } from "./PassengerHubModel";

export type VoiceAssistTarget = "pickup" | "destination";

export function applyReviewedVoiceText(
  booking: PassengerHubBookingInput,
  target: VoiceAssistTarget,
  text: string,
): PassengerHubBookingInput {
  const label = text.trim();
  if (!label || label.length > 160) {
    throw new TypeError("Reviewed place text must be 1–160 characters.");
  }

  return {
    ...booking,
    [target]: {
      ...booking[target],
      label,
      latitude: "",
      longitude: "",
    },
  };
}
