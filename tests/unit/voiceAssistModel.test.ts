import { applyReviewedVoiceText } from "../../src/preview/kona-fresh-ui/VoiceAssistModel";
import type { PassengerHubBookingInput } from "../../src/preview/kona-fresh-ui/PassengerHubModel";

const booking: PassengerHubBookingInput = {
  pickup: {
    label: "Pickup",
    latitude: "-1.2",
    longitude: "36.8",
  },
  destination: {
    label: "Destination",
    latitude: "-1.3",
    longitude: "36.9",
  },
  vehicle: "Boda-Boda",
  terrain: "Paved",
  mode: "Normal",
};

describe("VoiceAssistModel", () => {
  it("applies reviewed text only to its selected route and clears its stale coordinates", () => {
    expect(applyReviewedVoiceText(booking, "pickup", "  Adams Arcade  ")).toEqual({
      ...booking,
      pickup: {
        label: "Adams Arcade",
        latitude: "",
        longitude: "",
      },
    });
  });

  it("rejects empty or overlong reviewed text without changing route data", () => {
    expect(() => applyReviewedVoiceText(booking, "destination", "  ")).toThrow(
      "Reviewed place text must be 1–160 characters.",
    );
    expect(() =>
      applyReviewedVoiceText(booking, "destination", "x".repeat(161)),
    ).toThrow("Reviewed place text must be 1–160 characters.");
    expect(booking.destination.label).toBe("Destination");
    expect(booking.destination.latitude).toBe("-1.3");
  });
});
