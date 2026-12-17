import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { endpoints } from "../../client/endpoints";
import { generateIdempotencyKey } from "../../client/idempotency";
import type {
  AuthIdentity,
  LanguageMetadata,
  PassengerOrder,
  PassengerQuote,
  PaymentIntent,
  PickupEtaResponse,
} from "../../client/types";
import type { KonaRuntime } from "./KonaRuntime";
import {
  buildPassengerBooking,
  canRequestPassengerOrder,
  isActivePassengerOrder,
  isPassengerOrder,
  readQueuedPassengerBooking,
  type PassengerHubBookingInput,
  type PassengerHubMode,
  type PassengerHubTerrain,
  type PassengerHubVehicle,
  type QueuedPassengerBooking,
} from "./PassengerHubModel";

type ThemeMode = "light" | "dark" | "high-contrast";
type QuoteState = "idle" | "loading" | "ready" | "cached" | "error";
type ScreenFeedback = { kind: "error" | "notice"; message: string } | null;

interface PassengerHubScreenProps {
  runtime: KonaRuntime | null;
  isOffline: boolean;
  lowData: boolean;
  locale: string;
  supportedLocales: readonly string[];
  themeMode: ThemeMode;
  reduceMotion: boolean;
  onToggleOffline: () => void;
  onToggleLowData: () => void;
  onToggleReduceMotion: () => void;
  onThemeModeChange: (mode: ThemeMode) => void;
  onLocaleChange: (locale: string) => void;
}

interface CachedOwnedOrder {
  ownerId: string;
  order: PassengerOrder;
}

const POLL_INTERVAL_MS = 5_000;
const DEFAULT_BOOKING: PassengerHubBookingInput = {
  pickup: {
    label: "Kibera Stage 42, Nairobi",
    latitude: "-1.3127",
    longitude: "36.7885",
  },
  destination: {
    label: "Kenyatta National Hospital",
    latitude: "-1.3013",
    longitude: "36.8070",
  },
  vehicle: "Boda-Boda",
  terrain: "Paved",
  mode: "Normal",
};

const PRESETS = [
  {
    label: "Kibera → KNH",
    pickup: DEFAULT_BOOKING.pickup,
    destination: DEFAULT_BOOKING.destination,
  },
  {
    label: "Gikomba → KNH",
    pickup: {
      label: "Gikomba Market Gate B",
      latitude: "-1.2869",
      longitude: "36.8421",
    },
    destination: DEFAULT_BOOKING.destination,
  },
] as const;

const VEHICLES: readonly PassengerHubVehicle[] = [
  "Boda-Boda",
  "Small Car-Taxi",
  "Minibus/Bus",
  "Cargo-Lorry",
];
const TERRAINS: readonly PassengerHubTerrain[] = [
  "Paved",
  "Gravel",
  "Mud track",
];
const MODES: readonly PassengerHubMode[] = ["Normal", "Emergency"];

interface Palette {
  screen: string;
  surface: string;
  raised: string;
  input: string;
  text: string;
  muted: string;
  border: string;
  crimson: string;
  cyan: string;
  cyanSoft: string;
  teal: string;
  tealSoft: string;
  amber: string;
  amberSoft: string;
  red: string;
  redSoft: string;
}

function paletteFor(mode: ThemeMode): Palette {
  if (mode === "high-contrast") {
    return {
      screen: "#000000",
      surface: "#000000",
      raised: "#101010",
      input: "#000000",
      text: "#FFFFFF",
      muted: "#E5E5E5",
      border: "#FFFFFF",
      crimson: "#BE123C",
      cyan: "#22D3EE",
      cyanSoft: "#083344",
      teal: "#14B8A6",
      tealSoft: "#042F2E",
      amber: "#F59E0B",
      amberSoft: "#3B1F06",
      red: "#EF4444",
      redSoft: "#3B070C",
    };
  }
  if (mode === "light") {
    return {
      screen: "#F4F6F8",
      surface: "#FFFFFF",
      raised: "#EDF1F5",
      input: "#FFFFFF",
      text: "#111827",
      muted: "#475569",
      border: "#CBD5E1",
      crimson: "#BE123C",
      cyan: "#0891B2",
      cyanSoft: "#CFFAFE",
      teal: "#0F766E",
      tealSoft: "#CCFBF1",
      amber: "#B45309",
      amberSoft: "#FEF3C7",
      red: "#B91C1C",
      redSoft: "#FEE2E2",
    };
  }
  return {
    screen: "#0B0F19",
    surface: "#111827",
    raised: "#1F2937",
    input: "#0F172A",
    text: "#F8FAFC",
    muted: "#94A3B8",
    border: "#334155",
    crimson: "#BE123C",
    cyan: "#22D3EE",
    cyanSoft: "#083344",
    teal: "#14B8A6",
    tealSoft: "#042F2E",
    amber: "#F59E0B",
    amberSoft: "#3B1F06",
    red: "#EF4444",
    redSoft: "#3B070C",
  };
}

export default function PassengerHubScreen({
  runtime,
  isOffline,
  lowData,
  locale,
  supportedLocales,
  themeMode,
  reduceMotion,
  onToggleOffline,
  onToggleLowData,
  onToggleReduceMotion,
  onThemeModeChange,
  onLocaleChange,
}: PassengerHubScreenProps) {
  const colors = useMemo(() => paletteFor(themeMode), [themeMode]);
  const [identity, setIdentity] = useState<AuthIdentity | null>(null);
  const [identityLoading, setIdentityLoading] = useState(true);
  const [booking, setBooking] =
    useState<PassengerHubBookingInput>(DEFAULT_BOOKING);
  const [quote, setQuote] = useState<PassengerQuote | null>(null);
  const [quoteState, setQuoteState] = useState<QuoteState>("idle");
  const [quoteKey, setQuoteKey] = useState<string | null>(null);
  const [order, setOrder] = useState<PassengerOrder | null>(null);
  const [queuedBooking, setQueuedBooking] =
    useState<QueuedPassengerBooking | null>(null);
  const [eta, setEta] = useState<PickupEtaResponse | null>(null);
  const [paymentIntent, setPaymentIntent] = useState<PaymentIntent | null>(null);
  const [paymentPhone, setPaymentPhone] = useState("");
  const [feedback, setFeedback] = useState<ScreenFeedback>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [summaryVisible, setSummaryVisible] = useState(true);
  const [sosModalVisible, setSosModalVisible] = useState(false);
  const [languageModalVisible, setLanguageModalVisible] = useState(false);
  const [languageSearch, setLanguageSearch] = useState("");
  const [languages, setLanguages] = useState<LanguageMetadata[]>([]);
  const [languageLoading, setLanguageLoading] = useState(false);
  const [languageError, setLanguageError] = useState<string | null>(null);
  const pollInFlight = useRef(false);
  const queueSendInFlight = useRef(false);
  const autoSyncKey = useRef<string | null>(null);

  const canBook = canRequestPassengerOrder(identity);
  const canQuote = identity?.role === "client" || identity?.role === "guest";
  const currentBooking = useMemo(
    () => {
      try {
        return buildPassengerBooking(booking);
      } catch {
        return null;
      }
    },
    [booking],
  );
  const currentBookingKey = useMemo(
    () => (currentBooking ? JSON.stringify(currentBooking) : null),
    [currentBooking],
  );
  const quoteMatchesBooking =
    quote !== null &&
    currentBookingKey !== null &&
    quoteKey === currentBookingKey;
  const quoteExpired =
    quote === null || !Number.isFinite(Date.parse(quote.expires_at))
      ? true
      : Date.parse(quote.expires_at) <= Date.now();
  const activeOrder = order !== null && isActivePassengerOrder(order);
  const showEta =
    order !== null &&
    ["assigned", "en_route_pickup"].includes(order.status) &&
    Boolean(order.active_driver_id);
  const availableLanguages = languages.filter((language) =>
    supportedLocales.some((supported) =>
      supported.toLowerCase() === language.code.toLowerCase() ||
      supported.toLowerCase().startsWith(`${language.code.toLowerCase()}-`),
    ),
  );
  const filteredLanguages = availableLanguages.filter((language) => {
    const needle = languageSearch.trim().toLowerCase();
    return (
      !needle ||
      language.code.toLowerCase().includes(needle) ||
      language.english_name.toLowerCase().includes(needle) ||
      language.native_name.toLowerCase().includes(needle)
    );
  });

  useEffect(() => {
    if (!runtime) {
      setIdentityLoading(true);
      return;
    }
    let active = true;
    void (async () => {
      setIdentityLoading(true);
      try {
        const restoredIdentity =
          await runtime.apiClient?.getSessionIdentity() ?? null;
        if (!active) return;
        setIdentity(restoredIdentity);
        if (restoredIdentity) {
          const cachedValue = await runtime.offlineStorage.getEntity(
            "passenger-order",
            "active",
          );
          if (isCachedOwnedOrder(cachedValue, restoredIdentity.userId)) {
            setOrder(cachedValue.order);
            const cachedPayment = await runtime.offlineStorage.getEntity(
              "passenger-payment",
              cachedValue.order.order_id,
            );
            if (isPaymentIntent(cachedPayment)) setPaymentIntent(cachedPayment);
          }
        }
        const queue = await runtime.offlineStore.list();
        const queuedRecord = queue.find(
          (record) =>
            record.url === endpoints.passenger.orders &&
            (record.state === "pending" || record.state === "retrying") &&
            record.reconciliation_payload?.screen === "passenger-hub",
        );
        if (queuedRecord && active) {
          setQueuedBooking(
            readQueuedPassengerBooking(
              queuedRecord.body,
              queuedRecord.idempotency_key,
            ),
          );
        }
      } catch (error) {
        if (active) setFeedback({ kind: "error", message: errorMessage(error) });
      } finally {
        if (active) setIdentityLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [runtime]);

  useEffect(() => {
    if (
      !runtime?.apiClient ||
      !identity ||
      identity.role !== "client" ||
      !order ||
      !isActivePassengerOrder(order) ||
      isOffline
    ) {
      return;
    }
    let active = true;
    const poll = async () => {
      if (pollInFlight.current) return;
      pollInFlight.current = true;
      try {
        const response = await runtime.apiClient?.getPassengerOrder(order.order_id);
        if (!active || !response) return;
        setOrder(response.order);
        await cacheOwnedOrder(runtime, identity.userId, response.order);
        if (
          ["assigned", "en_route_pickup"].includes(response.order.status) &&
          response.order.active_driver_id
        ) {
          const etaResponse = await runtime.apiClient?.getPickupEta(
            response.order.order_id,
          );
          if (active && etaResponse) setEta(etaResponse);
        }
      } catch (error) {
        if (active) {
          setFeedback({
            kind: "notice",
            message: `Live refresh unavailable; showing the last saved trip. ${errorMessage(error)}`,
          });
        }
      } finally {
        pollInFlight.current = false;
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), POLL_INTERVAL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [identity, isOffline, order?.order_id, order?.status, runtime]);

  useEffect(() => {
    if (
      !runtime?.apiClient ||
      !paymentIntent ||
      !["initiated", "pending_provider"].includes(paymentIntent.status) ||
      isOffline
    ) {
      return;
    }
    let active = true;
    const poll = async () => {
      try {
        const response = await runtime.apiClient?.getPaymentIntent(
          paymentIntent.intent_id,
        );
        if (!active || !response) return;
        setPaymentIntent(response.intent);
        await runtime.offlineStorage.putEntity(
          "passenger-payment",
          response.intent.order_id ?? response.intent.intent_id,
          response.intent,
        );
      } catch (error) {
        if (active) {
          setFeedback({
            kind: "notice",
            message: `Payment status could not be refreshed. ${errorMessage(error)}`,
          });
        }
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), POLL_INTERVAL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isOffline, paymentIntent?.intent_id, paymentIntent?.status, runtime]);

  const updateRoute = (
    field: "pickup" | "destination",
    update: Partial<PassengerHubBookingInput["pickup"]>,
  ) => {
    setBooking((current) => ({
      ...current,
      [field]: { ...current[field], ...update },
    }));
    setQuote(null);
    setQuoteKey(null);
    setQuoteState("idle");
  };

  const persistOrder = useCallback(
    async (nextOrder: PassengerOrder) => {
      if (!runtime || !identity) return;
      setOrder(nextOrder);
      await cacheOwnedOrder(runtime, identity.userId, nextOrder);
    },
    [identity, runtime],
  );

  const createGuestSession = async () => {
    if (!runtime?.apiClient) {
      setFeedback({
        kind: "error",
        message:
          runtime?.configurationError ??
          "The secure KONA API runtime is not ready.",
      });
      return;
    }
    if (isOffline) {
      setFeedback({
        kind: "notice",
        message:
          "Guest session creation needs connectivity. No session was created; try again online.",
      });
      return;
    }
    setBusyAction("guest");
    setFeedback(null);
    try {
      await runtime.apiClient.createGuestSession({ preferredLocale: locale });
      const restoredIdentity = await runtime.apiClient.getSessionIdentity();
      if (!restoredIdentity || restoredIdentity.role !== "guest") {
        throw new Error("The server did not return a restorable guest session.");
      }
      setIdentity(restoredIdentity);
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error) });
    } finally {
      setBusyAction(null);
    }
  };

  const requestQuote = async () => {
    if (!runtime?.apiClient || !canQuote) {
      setFeedback({
        kind: "error",
        message: "Create a guest session before requesting a live quote.",
      });
      return;
    }
    setFeedback(null);
    setQuoteState("loading");
    try {
      const request = buildPassengerBooking(booking);
      const requestKey = JSON.stringify(request);
      if (isOffline) {
        const cached = await runtime.offlineStorage.getEntity(
          "passenger-quote",
          requestKey,
        );
        if (isCachedQuote(cached)) {
          setQuote(cached.quote);
          setQuoteKey(requestKey);
          setQuoteState("cached");
          setFeedback({
            kind: "notice",
            message:
              "Showing a saved server quote. It is not refreshed and may be expired; booking remains server-confirmed only.",
          });
        } else {
          setQuote(null);
          setQuoteKey(null);
          setQuoteState("error");
          setFeedback({
            kind: "notice",
            message:
              "Quotes require connectivity. No cached quote exists for this exact route.",
          });
        }
        return;
      }
      const response = await runtime.apiClient.createPassengerQuote(request);
      setQuote(response.quote);
      setQuoteKey(requestKey);
      setQuoteState("ready");
      await runtime.offlineStorage.putEntity("passenger-quote", requestKey, {
        status: response.status,
        quote: response.quote,
      });
    } catch (error) {
      setQuote(null);
      setQuoteKey(null);
      setQuoteState("error");
      setFeedback({ kind: "error", message: errorMessage(error) });
    }
  };

  const submitOrder = async () => {
    if (!runtime?.apiClient || !quoteMatchesBooking || quoteExpired) {
      setFeedback({
        kind: "error",
        message:
          "Request a current server quote for this route before continuing.",
      });
      return;
    }
    if (!canRequestPassengerOrder(identity)) {
      setFeedback({
        kind: "notice",
        message:
          "Guest sessions can request quotes only. Client sign-in is not implemented in this app yet, so no order was sent.",
      });
      return;
    }
    setBusyAction("order");
    setFeedback(null);
    try {
      const request = buildPassengerBooking(booking);
      if (isOffline) {
        const idempotencyKey = generateIdempotencyKey();
        await runtime.offlineStore.enqueue({
          method: "POST",
          url: endpoints.passenger.orders,
          body: { action_type: "CREATE_TRIP", payload: request },
          idempotencyKey,
          reconciliationPayload: { screen: "passenger-hub" },
        });
        setQueuedBooking({ booking: request, idempotencyKey });
        setFeedback({
          kind: "notice",
          message:
            "Queued, not sent or confirmed. The original idempotency key is saved for an online retry.",
        });
        return;
      }
      const response = await runtime.apiClient.createPassengerOrder(request);
      await persistOrder(response.order);
      setFeedback({
        kind: "notice",
        message: "Trip request confirmed by the server.",
      });
      setQuoteState("idle");
      setQuote(null);
      setQuoteKey(null);
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error) });
    } finally {
      setBusyAction(null);
    }
  };

  const sendQueuedOrder = useCallback(async () => {
    if (!runtime?.apiClient || !identity || !canRequestPassengerOrder(identity)) {
      setFeedback({
        kind: "error",
        message: "A valid client session is required to send this queued order.",
      });
      return;
    }
    if (isOffline || !queuedBooking || queueSendInFlight.current) return;
    queueSendInFlight.current = true;
    setBusyAction("sync-order");
    setFeedback(null);
    try {
      const response = await runtime.apiClient.createPassengerOrder(
        queuedBooking.booking,
        queuedBooking.idempotencyKey,
      );
      await runtime.offlineStorage.updateOutbox(
        queuedBooking.idempotencyKey,
        {
          state: "synced",
          next_attempt_at: null,
          last_error: null,
          updated_at: Date.now(),
        },
      );
      await persistOrder(response.order);
      setQueuedBooking(null);
      setFeedback({
        kind: "notice",
        message:
          "The server confirmed the queued request. Its original idempotency key was reused.",
      });
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error) });
    } finally {
      queueSendInFlight.current = false;
      setBusyAction(null);
    }
  }, [identity, isOffline, persistOrder, queuedBooking, runtime]);

  useEffect(() => {
    if (isOffline) {
      autoSyncKey.current = null;
      return;
    }
    if (
      queuedBooking &&
      identity?.role === "client" &&
      autoSyncKey.current !== queuedBooking.idempotencyKey
    ) {
      autoSyncKey.current = queuedBooking.idempotencyKey;
      void sendQueuedOrder();
    }
  }, [
    identity?.role,
    isOffline,
    queuedBooking?.idempotencyKey,
    sendQueuedOrder,
  ]);

  const refreshOrder = async () => {
    if (!runtime?.apiClient || !identity || identity.role !== "client" || !order) {
      return;
    }
    setBusyAction("refresh");
    setFeedback(null);
    try {
      const response = await runtime.apiClient.getPassengerOrder(order.order_id);
      await persistOrder(response.order);
      if (
        ["assigned", "en_route_pickup"].includes(response.order.status) &&
        response.order.active_driver_id
      ) {
        setEta(await runtime.apiClient.getPickupEta(response.order.order_id));
      }
    } catch (error) {
      setFeedback({
        kind: "notice",
        message: `The last saved trip is still shown. ${errorMessage(error)}`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const cancelOrder = async () => {
    if (!runtime?.apiClient || !order || identity?.role !== "client") return;
    setBusyAction("cancel");
    setFeedback(null);
    try {
      const response = await runtime.apiClient.cancelPassengerOrder(order.order_id);
      await persistOrder(response.order);
      setConfirmCancel(false);
      setFeedback({ kind: "notice", message: "Cancellation confirmed by the server." });
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error) });
    } finally {
      setBusyAction(null);
    }
  };

  const startStkCheckout = async () => {
    if (!runtime?.apiClient || !identity || !order || !canQuote) return;
    if (isOffline) {
      setFeedback({
        kind: "notice",
        message:
          "M-Pesa checkout requires connectivity and was not queued or sent.",
      });
      return;
    }
    if (!/^\+[1-9]\d{1,14}$/.test(paymentPhone.trim())) {
      setFeedback({
        kind: "error",
        message: "Enter the payer phone in E.164 format (for example +2547…).",
      });
      return;
    }
    setBusyAction("payment");
    setFeedback(null);
    try {
      const response = await runtime.apiClient.createPaymentIntent({
        rail: "mpesa_stk",
        purpose: "trip_fare",
        payerId: identity.userId,
        payerRole: identity.role,
        payerPhoneE164: paymentPhone.trim(),
        amountMinor: order.fare.total_minor,
        currency: order.fare.currency,
        orderId: order.order_id,
      });
      setPaymentIntent(response.intent);
      await runtime.offlineStorage.putEntity(
        "passenger-payment",
        order.order_id,
        response.intent,
      );
      setFeedback({
        kind: "notice",
        message: "Checkout request accepted; waiting for provider confirmation.",
      });
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error) });
    } finally {
      setBusyAction(null);
    }
  };

  const reconcilePayment = async () => {
    if (!runtime?.apiClient || !paymentIntent || isOffline) return;
    setBusyAction("reconcile");
    setFeedback(null);
    try {
      const response = await runtime.apiClient.reconcilePaymentIntent(
        paymentIntent.intent_id,
      );
      setPaymentIntent(response.intent);
      await runtime.offlineStorage.putEntity(
        "passenger-payment",
        response.intent.order_id ?? response.intent.intent_id,
        response.intent,
      );
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error) });
    } finally {
      setBusyAction(null);
    }
  };

  const triggerSos = async () => {
    if (!runtime?.apiClient || !identity || !canQuote) {
      setFeedback({
        kind: "error",
        message: "Create a guest session before opening an online SOS session.",
      });
      return;
    }
    if (isOffline) {
      setFeedback({
        kind: "notice",
        message:
          "No online SOS session was opened. Use USSD *384*88# or your local emergency service.",
      });
      return;
    }
    setBusyAction("sos");
    setFeedback(null);
    try {
      const response = await runtime.apiClient.initiatePassengerSos({
        ...(order ? { orderId: order.order_id } : {}),
        locale,
      });
      setFeedback({
        kind: "notice",
        message: `SOS session ${response.session.session_id} opened (${response.session.status}).`,
      });
      setSosModalVisible(false);
    } catch (error) {
      setFeedback({ kind: "error", message: errorMessage(error) });
    } finally {
      setBusyAction(null);
    }
  };

  const openLanguageCatalog = async () => {
    setLanguageModalVisible(true);
    setLanguageError(null);
    if (languages.length > 0) return;
    if (!runtime) {
      setLanguageError("Runtime is not ready.");
      return;
    }
    setLanguageLoading(true);
    try {
      const cached = await runtime.offlineStorage.getEntity(
        "i18n-languages",
        "catalog",
      );
      if (isLanguageCatalog(cached)) setLanguages(cached.languages);
      if (isOffline) {
        if (!isLanguageCatalog(cached)) {
          setLanguageError("No cached language catalog is available offline.");
        }
        return;
      }
      if (!runtime.apiClient) {
        setLanguageError(
          runtime.configurationError ?? "The API client is not configured.",
        );
        return;
      }
      const response = await runtime.apiClient.get<{
        status: "ok";
        languages: LanguageMetadata[];
      }>(endpoints.i18n.languages);
      setLanguages(response.languages);
      await runtime.offlineStorage.putEntity(
        "i18n-languages",
        "catalog",
        response,
      );
    } catch (error) {
      setLanguageError(errorMessage(error));
    } finally {
      setLanguageLoading(false);
    }
  };

  const selectLanguage = (language: LanguageMetadata) => {
    const selected = supportedLocales.find(
      (supported) =>
        supported.toLowerCase() === language.code.toLowerCase() ||
        supported.toLowerCase().startsWith(`${language.code.toLowerCase()}-`),
    );
    if (!selected) return;
    onLocaleChange(selected);
    setLanguageModalVisible(false);
  };

  const onPreset = (preset: (typeof PRESETS)[number]) => {
    setBooking((current) => ({
      ...current,
      pickup: { ...preset.pickup },
      destination: { ...preset.destination },
    }));
    setQuote(null);
    setQuoteKey(null);
    setQuoteState("idle");
  };

  const isQuoteReady =
    quoteMatchesBooking && !quoteExpired && quoteState !== "error";
  const orderStatusLabel = order ? formatOrderStatus(order.status) : "No active trip";
  const summary =
    order
      ? `Trip ${formatOrderStatus(order.status)} from ${order.pickup_label} to ${order.destination_label}.`
      : quote && quoteMatchesBooking
        ? `Pickup ${booking.pickup.label}; destination ${booking.destination.label}; ${booking.vehicle}; ${formatMoney(quote.fare.total_minor, quote.fare.currency)}.`
        : "Enter pickup and destination to request a server quote.";

  return (
    <View style={[styles.root, { backgroundColor: colors.screen }]}>
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <View style={[styles.brandMark, { borderColor: colors.border }]}>
            <Text style={[styles.brandK, { color: colors.crimson }]}>K</Text>
          </View>
          <View>
            <Text style={[styles.brandName, { color: colors.text }]}>KONA</Text>
            <Text style={[styles.caption, { color: colors.muted }]}>
              PASSENGER HUB
            </Text>
          </View>
        </View>
        <Pill
          label={
            identityLoading
              ? "RESTORING SESSION"
              : identity
                ? `${identity.role.toUpperCase()} SESSION`
                : "NO SESSION"
          }
          colors={colors}
          tone={identity ? "teal" : "amber"}
        />
      </View>

      <View style={styles.controls}>
        <ActionButton
          label={isOffline ? "OFFLINE · PREVIEW" : "ONLINE · PREVIEW"}
          onPress={onToggleOffline}
          colors={colors}
          tone={isOffline ? "amber" : "teal"}
        />
        <ActionButton
          label={`LOW DATA ${lowData ? "ON" : "OFF"}`}
          onPress={onToggleLowData}
          colors={colors}
        />
        <ActionButton
          label={themeMode === "high-contrast" ? "CONTRAST ON" : "CONTRAST"}
          onPress={() =>
            onThemeModeChange(
              themeMode === "high-contrast" ? "dark" : "high-contrast",
            )
          }
          colors={colors}
        />
        <ActionButton
          label={reduceMotion ? "MOTION OFF" : "MOTION"}
          onPress={onToggleReduceMotion}
          colors={colors}
        />
        <ActionButton
          label="LANGUAGE"
          onPress={() => void openLanguageCatalog()}
          colors={colors}
        />
        <ActionButton
          label="SOS"
          onPress={() => setSosModalVisible(true)}
          colors={colors}
          tone="red"
        />
      </View>
      <Text style={[styles.caption, { color: colors.muted }]}>
        Network toggle is a preview override; it does not detect device connectivity.
      </Text>

      <Text style={[styles.ussdFallback, { color: colors.amber }]}>
        LOW-BANDWIDTH FALLBACK · USSD *384*88#
      </Text>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.stepper}
      >
        {[
          "1 SESSION",
          "2 ROUTE",
          "3 QUOTE",
          "4 DRIVER",
          "5 LIVE TRIP",
          "6 PAYMENT",
        ].map((stage, index) => (
          <View
            key={stage}
            style={[
              styles.step,
              {
                backgroundColor: index === 0 ? colors.cyanSoft : colors.raised,
                borderColor: index === 0 ? colors.cyan : colors.border,
              },
            ]}
          >
            <Text
              style={[
                styles.stepText,
                { color: index === 0 ? colors.cyan : colors.muted },
              ]}
            >
              {stage}
            </Text>
          </View>
        ))}
      </ScrollView>

      <View style={styles.content}>
        <Card title="Passenger dashboard" eyebrow="RIDE · QUOTE · LIVE STATUS" colors={colors}>
          <Text style={[styles.body, { color: colors.muted }]}>
            {identity?.role === "guest"
              ? "Guest sessions can request quotes and view permitted guest-owned trips. Persisted ride orders require a client session."
              : identity?.role === "client"
                ? "Your client session can request a quote and submit a server-confirmed ride order."
                : "Create a secure guest session to request a live quote. Client sign-in is not implemented in this app yet."}
          </Text>
          {!identity && (
            <ActionButton
              label={busyAction === "guest" ? "CREATING GUEST SESSION…" : "CONTINUE AS GUEST"}
              onPress={() => void createGuestSession()}
              colors={colors}
              tone="cyan"
              disabled={identityLoading || busyAction !== null}
            />
          )}
          {identity?.role === "client" ? (
            <Pill
              label="CLIENT AUTHENTICATED · BOOKING ENABLED"
              colors={colors}
              tone="teal"
            />
          ) : identity?.role === "guest" ? (
            <Pill label="QUOTE-ONLY SESSION" colors={colors} tone="cyan" />
          ) : null}
        </Card>

        <Card title="Route, vehicle & terrain" eyebrow="COORDINATES REQUIRED FOR LIVE QUOTE" colors={colors}>
          <View style={styles.presetRow}>
            {PRESETS.map((preset) => (
              <ActionButton
                key={preset.label}
                label={preset.label}
                onPress={() => onPreset(preset)}
                colors={colors}
              />
            ))}
          </View>
          <RouteInput
            label="Pickup"
            value={booking.pickup}
            colors={colors}
            onChange={(update) => updateRoute("pickup", update)}
          />
          <RouteInput
            label="Destination"
            value={booking.destination}
            colors={colors}
            onChange={(update) => updateRoute("destination", update)}
          />
          {!lowData && (
            <RouteSketch
              pickup={booking.pickup.label}
              destination={booking.destination.label}
              colors={colors}
            />
          )}
          <Text style={[styles.label, { color: colors.muted }]}>
            VEHICLE TIER
          </Text>
          <View style={styles.presetRow}>
            {VEHICLES.map((vehicle) => (
              <Choice
                key={vehicle}
                label={vehicle}
                active={booking.vehicle === vehicle}
                onPress={() =>
                  setBooking((current) => ({ ...current, vehicle }))
                }
                colors={colors}
              />
            ))}
          </View>
          <Text style={[styles.label, { color: colors.muted }]}>TERRAIN</Text>
          <View style={styles.presetRow}>
            {TERRAINS.map((terrain) => (
              <Choice
                key={terrain}
                label={terrain}
                active={booking.terrain === terrain}
                onPress={() =>
                  setBooking((current) => ({ ...current, terrain }))
                }
                colors={colors}
              />
            ))}
          </View>
          <Text style={[styles.label, { color: colors.muted }]}>TRIP MODE</Text>
          <View style={styles.presetRow}>
            {MODES.map((mode) => (
              <Choice
                key={mode}
                label={mode}
                active={booking.mode === mode}
                onPress={() =>
                  setBooking((current) => ({ ...current, mode }))
                }
                colors={colors}
                danger={mode === "Emergency"}
              />
            ))}
          </View>
          <ActionButton
            label={
              quoteState === "loading"
                ? "REQUESTING LIVE QUOTE…"
                : "GET LIVE SERVER QUOTE"
            }
            onPress={() => void requestQuote()}
            colors={colors}
            tone="cyan"
            disabled={
              quoteState === "loading" ||
              busyAction !== null ||
              !canQuote ||
              identityLoading
            }
          />
          {quoteState === "error" ? (
            <Pill label="QUOTE NOT AVAILABLE" colors={colors} tone="red" />
          ) : null}
          {quote && quoteMatchesBooking ? (
            <QuoteBreakdown
              quote={quote}
              cached={quoteState === "cached"}
              expired={quoteExpired}
              colors={colors}
            />
          ) : (
            <Text style={[styles.caption, { color: colors.muted }]}>
              No estimated fare is shown before the backend returns a quote.
            </Text>
          )}
          {quote && quoteMatchesBooking ? (
            <View style={styles.actionStack}>
              {!canBook ? (
                <Pill
                  label="GUEST QUOTES ONLY · CLIENT SIGN-IN UNAVAILABLE"
                  colors={colors}
                  tone="amber"
                />
              ) : null}
              <ActionButton
                label={
                  queuedBooking
                    ? "ORDER ALREADY QUEUED"
                    : busyAction === "order"
                      ? "SUBMITTING…"
                      : isOffline
                        ? "QUEUE ORDER · NOT CONFIRMED"
                        : "REQUEST RIDE"
                }
                onPress={() => void submitOrder()}
                colors={colors}
                tone="red"
                disabled={
                  busyAction !== null ||
                  queuedBooking !== null ||
                  !canBook ||
                  quoteExpired ||
                  !isQuoteReady
                }
              />
            </View>
          ) : null}
        </Card>

        {queuedBooking ? (
          <Card title="Offline order queue" eyebrow="PERSISTED · NOT A CONFIRMED RIDE" colors={colors}>
            <Pill
              label="QUEUED · SERVER HAS NOT RECEIVED THIS ORDER"
              colors={colors}
              tone="amber"
            />
            <Text style={[styles.body, { color: colors.muted }]}>
              Idempotency key saved locally: {queuedBooking.idempotencyKey.slice(0, 12)}…
            </Text>
            {!isOffline ? (
              <ActionButton
                label={
                  busyAction === "sync-order"
                    ? "SENDING…"
                    : "SEND QUEUED ORDER"
                }
                onPress={() => void sendQueuedOrder()}
                colors={colors}
                tone="cyan"
                disabled={busyAction !== null}
              />
            ) : null}
          </Card>
        ) : null}

        {order ? (
          <Card
            title={order.status === "in_trip" ? "Journey in progress" : "Driver & live trip"}
            eyebrow={`ORDER ${order.order_id}`}
            colors={colors}
          >
            <View style={styles.orderStatusRow}>
              <Pill
                label={orderStatusLabel.toUpperCase()}
                colors={colors}
                tone={order.status === "in_trip" ? "teal" : "cyan"}
              />
              <Text style={[styles.caption, { color: colors.muted }]}>
                {isOffline ? "LAST SAVED" : "AUTO-REFRESH · 5 SEC"}
              </Text>
            </View>
            <RouteSketch
              pickup={order.pickup_label}
              destination={order.destination_label}
              colors={colors}
            />
            <MetricRow
              label="Driver"
              value={order.active_driver_id ?? "Awaiting assignment"}
              colors={colors}
            />
            <MetricRow
              label="Trip estimate"
              value={`${formatDistance(order.trip_distance_meters)} · ${formatDuration(order.estimated_trip_eta_seconds)}`}
              colors={colors}
            />
            <MetricRow
              label="Fare"
              value={formatMoney(order.fare.total_minor, order.fare.currency)}
              colors={colors}
            />
            {showEta ? (
              <View
                style={[
                  styles.etaBox,
                  {
                    backgroundColor: colors.tealSoft,
                    borderColor: colors.teal,
                  },
                ]}
              >
                <Text style={[styles.label, { color: colors.teal }]}>
                  PICKUP ETA · {eta?.status?.toUpperCase() ?? "LOADING"}
                </Text>
                <Text style={[styles.metricValue, { color: colors.text }]}>
                  {eta?.pickup_eta.pickup_eta_seconds == null
                    ? "Estimate unavailable"
                    : `${formatDuration(eta.pickup_eta.pickup_eta_seconds)}${
                        eta.pickup_eta.is_stale ? " · STALE" : ""
                      }`}
                </Text>
                <Text style={[styles.caption, { color: colors.muted }]}>
                  {eta?.sms_summary ?? "Waiting for telemetry-backed pickup estimate."}
                </Text>
              </View>
            ) : null}
            <View style={styles.presetRow}>
              <ActionButton
                label={busyAction === "refresh" ? "REFRESHING…" : "REFRESH NOW"}
                onPress={() => void refreshOrder()}
                colors={colors}
                disabled={busyAction !== null || isOffline}
              />
              {identity?.role === "client" &&
              !["in_trip", "completed", "settled", "cancelled", "expired", "reversed"].includes(order.status) ? (
                <ActionButton
                  label="CANCEL RIDE"
                  onPress={() => setConfirmCancel(true)}
                  colors={colors}
                  tone="red"
                  disabled={isOffline || busyAction !== null}
                />
              ) : null}
            </View>
            {isOffline ? (
              <Text style={[styles.caption, { color: colors.amber }]}>
                Showing the last saved trip. Live refresh and cancellation are unavailable offline.
              </Text>
            ) : null}
            {confirmCancel ? (
              <View
                style={[
                  styles.confirmBox,
                  { borderColor: colors.red, backgroundColor: colors.redSoft },
                ]}
              >
                <Text style={[styles.body, { color: colors.text }]}>
                  Cancel this ride? The status changes only after the server confirms.
                </Text>
                <View style={styles.presetRow}>
                  <ActionButton
                    label="CONFIRM CANCEL"
                    onPress={() => void cancelOrder()}
                    colors={colors}
                    tone="red"
                    disabled={busyAction !== null}
                  />
                  <ActionButton
                    label="KEEP RIDE"
                    onPress={() => setConfirmCancel(false)}
                    colors={colors}
                  />
                </View>
              </View>
            ) : null}
          </Card>
        ) : null}

        {order?.status === "completed" || order?.status === "settled" ? (
          <Card title="Payment & receipt" eyebrow="NO CASH CHECKOUT API" colors={colors}>
            {paymentIntent ? (
              <>
                <Pill
                  label={`M-PESA · ${paymentIntent.status.toUpperCase()}`}
                  colors={colors}
                  tone={
                    paymentIntent.status === "succeeded"
                      ? "teal"
                      : paymentIntent.status === "failed"
                        ? "red"
                        : "amber"
                  }
                />
                <MetricRow
                  label="Amount"
                  value={formatMoney(paymentIntent.amount_minor, paymentIntent.currency)}
                  colors={colors}
                />
                <MetricRow
                  label="Receipt"
                  value={paymentIntent.provider_receipt_number ?? "Awaiting provider receipt"}
                  colors={colors}
                />
                <MetricRow
                  label="Reference"
                  value={paymentIntent.account_reference}
                  colors={colors}
                />
                {["initiated", "pending_provider", "failed", "timed_out"].includes(
                  paymentIntent.status,
                ) ? (
                  <ActionButton
                    label={
                      busyAction === "reconcile"
                        ? "RECONCILING…"
                        : "RECONCILE M-PESA STATUS"
                    }
                    onPress={() => void reconcilePayment()}
                    colors={colors}
                    disabled={isOffline || busyAction !== null}
                  />
                ) : null}
              </>
            ) : (
              <>
                <Text style={[styles.body, { color: colors.muted }]}>
                  M-Pesa STK is live-wired. Cash is a driver handoff, not an online checkout; no cash payment request is sent here.
                </Text>
                {isOffline ? (
                  <Text style={[styles.caption, { color: colors.amber }]}>
                    Offline checkout is not queued. Reconnect before sending a provider request.
                  </Text>
                ) : null}
                <TextInput
                  accessibilityLabel="M-Pesa payer phone in E.164 format"
                  value={paymentPhone}
                  onChangeText={setPaymentPhone}
                  placeholder="+2547…"
                  placeholderTextColor={colors.muted}
                  keyboardType="phone-pad"
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.input,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                />
                <ActionButton
                  label={
                    busyAction === "payment"
                      ? "SENDING STK REQUEST…"
                      : `SEND M-PESA STK · ${formatMoney(order.fare.total_minor, order.fare.currency)}`
                  }
                  onPress={() => void startStkCheckout()}
                  colors={colors}
                  tone="red"
                  disabled={isOffline || busyAction !== null}
                />
              </>
            )}
          </Card>
        ) : null}

        <Card title="Audio / voice assist" eyebrow="REVIEW BEFORE APPLYING" colors={colors}>
          <ActionButton
            label={summaryVisible ? "HIDE TRIP SUMMARY" : "SHOW TRIP SUMMARY"}
            onPress={() => setSummaryVisible((visible) => !visible)}
            colors={colors}
            tone="cyan"
          />
          {summaryVisible ? (
            <View
              style={[
                styles.summaryBox,
                { backgroundColor: colors.input, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.label, { color: colors.cyan }]}>
                READABLE SUMMARY
              </Text>
              <Text
                accessibilityLiveRegion="polite"
                style={[styles.body, { color: colors.text }]}
              >
                {summary}
              </Text>
            </View>
          ) : null}
          <Text style={[styles.caption, { color: colors.muted }]}>
            Voice recording, speech playback, and attachment upload are not implemented in this slice. No simulated transcript is applied to your route. Use the visible route fields or USSD *384*88#.
          </Text>
        </Card>

        {feedback ? (
          <View
            accessibilityRole={feedback.kind === "error" ? "alert" : "summary"}
            style={[
              styles.feedback,
              {
                borderColor:
                  feedback.kind === "error" ? colors.red : colors.amber,
                backgroundColor:
                  feedback.kind === "error" ? colors.redSoft : colors.amberSoft,
              },
            ]}
          >
            <Text style={[styles.body, { color: colors.text }]}>
              {feedback.message}
            </Text>
          </View>
        ) : null}
      </View>

      <Modal
        visible={sosModalVisible}
        transparent
        animationType={reduceMotion ? "none" : "fade"}
        onRequestClose={() => setSosModalVisible(false)}
      >
        <View style={styles.modalScrim}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.surface, borderColor: colors.red },
            ]}
          >
            <Text style={[styles.title, { color: colors.text }]}>
              Emergency SOS
            </Text>
            <Text style={[styles.body, { color: colors.muted }]}>
              Online action opens a real priority helpline session. If offline, no session is reported as opened; use USSD *384*88#.
            </Text>
            <View style={styles.presetRow}>
              <ActionButton
                label={busyAction === "sos" ? "OPENING SOS…" : "OPEN SOS SESSION"}
                onPress={() => void triggerSos()}
                colors={colors}
                tone="red"
                disabled={busyAction !== null}
              />
              <ActionButton
                label="CLOSE"
                onPress={() => setSosModalVisible(false)}
                colors={colors}
              />
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={languageModalVisible}
        transparent
        animationType={reduceMotion ? "none" : "fade"}
        onRequestClose={() => setLanguageModalVisible(false)}
      >
        <View style={styles.modalScrim}>
          <View
            style={[
              styles.languageModal,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.title, { color: colors.text }]}>
                Language catalog
              </Text>
              <ActionButton
                label="CLOSE"
                onPress={() => setLanguageModalVisible(false)}
                colors={colors}
              />
            </View>
            <Text style={[styles.caption, { color: colors.muted }]}>
              GET /api/v1/i18n/languages · cached when available
            </Text>
            <Text style={[styles.caption, { color: colors.muted }]}>
              Locale selection updates the preference only; translating this screen is not wired yet.
            </Text>
            <TextInput
              accessibilityLabel="Search languages"
              value={languageSearch}
              onChangeText={setLanguageSearch}
              placeholder="Search name or code"
              placeholderTextColor={colors.muted}
              style={[
                styles.input,
                {
                  backgroundColor: colors.input,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
            {languageLoading ? (
              <Text style={[styles.body, { color: colors.muted }]}>
                Loading catalog…
              </Text>
            ) : null}
            {languageError ? (
              <Text style={[styles.body, { color: colors.red }]}>
                {languageError}
              </Text>
            ) : null}
            <ScrollView style={styles.languageList}>
              {filteredLanguages.map((language) => (
                <Pressable
                  key={language.code}
                  accessibilityRole="button"
                  onPress={() => selectLanguage(language)}
                  style={[
                    styles.languageItem,
                    { borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.body, { color: colors.text }]}>
                    {language.native_name} · {language.english_name}
                  </Text>
                  <Text style={[styles.caption, { color: colors.muted }]}>
                    {language.code}
                  </Text>
                </Pressable>
              ))}
              {!languageLoading && !languageError && filteredLanguages.length === 0 ? (
                <Text style={[styles.body, { color: colors.muted }]}>
                  No supported languages found.
                </Text>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Card({
  title,
  eyebrow,
  colors,
  children,
}: {
  title: string;
  eyebrow: string;
  colors: Palette;
  children: React.ReactNode;
}) {
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={styles.cardHeading}>
        <Text style={[styles.eyebrow, { color: colors.cyan }]}>{eyebrow}</Text>
        <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

function RouteInput({
  label,
  value,
  colors,
  onChange,
}: {
  label: string;
  value: PassengerHubBookingInput["pickup"];
  colors: Palette;
  onChange: (value: Partial<PassengerHubBookingInput["pickup"]>) => void;
}) {
  return (
    <View style={styles.routeInputGroup}>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      <TextInput
        accessibilityLabel={`${label} landmark`}
        value={value.label}
        onChangeText={(text) => onChange({ label: text })}
        placeholder={`${label} landmark`}
        placeholderTextColor={colors.muted}
        style={[
          styles.input,
          {
            backgroundColor: colors.input,
            borderColor: colors.border,
            color: colors.text,
          },
        ]}
      />
      <View style={styles.coordinateRow}>
        <TextInput
          accessibilityLabel={`${label} latitude`}
          value={value.latitude}
          onChangeText={(text) => onChange({ latitude: text })}
          placeholder="Latitude"
          placeholderTextColor={colors.muted}
          keyboardType="decimal-pad"
          style={[
            styles.input,
            styles.coordinateInput,
            {
              backgroundColor: colors.input,
              borderColor: colors.border,
              color: colors.text,
            },
          ]}
        />
        <TextInput
          accessibilityLabel={`${label} longitude`}
          value={value.longitude}
          onChangeText={(text) => onChange({ longitude: text })}
          placeholder="Longitude"
          placeholderTextColor={colors.muted}
          keyboardType="decimal-pad"
          style={[
            styles.input,
            styles.coordinateInput,
            {
              backgroundColor: colors.input,
              borderColor: colors.border,
              color: colors.text,
            },
          ]}
        />
      </View>
    </View>
  );
}

function RouteSketch({
  pickup,
  destination,
  colors,
}: {
  pickup: string;
  destination: string;
  colors: Palette;
}) {
  return (
    <View
      accessibilityLabel={`Route from ${pickup} to ${destination}`}
      style={[
        styles.routeSketch,
        { backgroundColor: colors.input, borderColor: colors.border },
      ]}
    >
      <View style={styles.routeStops}>
        <View style={[styles.routeDot, { backgroundColor: colors.crimson }]} />
        <View style={[styles.routeLine, { borderColor: colors.cyan }]} />
        <View style={[styles.routeDot, { backgroundColor: colors.teal }]} />
      </View>
      <View style={styles.routeLabels}>
        <Text numberOfLines={1} style={[styles.body, { color: colors.text }]}>
          A · {pickup}
        </Text>
        <Text numberOfLines={1} style={[styles.body, { color: colors.text }]}>
          B · {destination}
        </Text>
      </View>
      <Text style={[styles.caption, { color: colors.muted }]}>
        Route preview · no map tiles or external imagery
      </Text>
    </View>
  );
}

function Choice({
  label,
  active,
  onPress,
  colors,
  danger = false,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  colors: Palette;
  danger?: boolean;
}) {
  const highlight = danger && active ? colors.red : colors.cyan;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[
        styles.choice,
        {
          backgroundColor: active
            ? danger
              ? colors.redSoft
              : colors.cyanSoft
            : colors.raised,
          borderColor: active ? highlight : colors.border,
        },
      ]}
    >
      <Text style={[styles.caption, { color: active ? highlight : colors.text }]}>
        {label}
      </Text>
    </Pressable>
  );
}

function ActionButton({
  label,
  onPress,
  colors,
  tone,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  colors: Palette;
  tone?: "cyan" | "teal" | "amber" | "red";
  disabled?: boolean;
}) {
  const toneColor =
    tone === "red"
      ? colors.red
      : tone === "amber"
        ? colors.amber
        : tone === "teal"
          ? colors.teal
          : tone === "cyan"
            ? colors.cyan
            : colors.border;
  const toneBackground =
    tone === "red"
      ? colors.redSoft
      : tone === "amber"
        ? colors.amberSoft
        : tone === "teal"
          ? colors.tealSoft
          : tone === "cyan"
            ? colors.cyanSoft
            : colors.raised;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.actionButton,
        {
          backgroundColor: toneBackground,
          borderColor: toneColor,
          opacity: disabled ? 0.55 : 1,
        },
      ]}
    >
      <Text style={[styles.actionText, { color: colors.text }]}>{label}</Text>
    </Pressable>
  );
}

function Pill({
  label,
  colors,
  tone,
}: {
  label: string;
  colors: Palette;
  tone: "cyan" | "teal" | "amber" | "red";
}) {
  const foreground =
    tone === "teal"
      ? colors.teal
      : tone === "amber"
        ? colors.amber
        : tone === "red"
          ? colors.red
          : colors.cyan;
  const background =
    tone === "teal"
      ? colors.tealSoft
      : tone === "amber"
        ? colors.amberSoft
        : tone === "red"
          ? colors.redSoft
          : colors.cyanSoft;
  return (
    <View style={[styles.pill, { borderColor: foreground, backgroundColor: background }]}>
      <Text style={[styles.pillText, { color: foreground }]}>{label}</Text>
    </View>
  );
}

function QuoteBreakdown({
  quote,
  cached,
  expired,
  colors,
}: {
  quote: PassengerQuote;
  cached: boolean;
  expired: boolean;
  colors: Palette;
}) {
  return (
    <View style={[styles.quoteBox, { backgroundColor: colors.input, borderColor: colors.border }]}>
      <Pill
        label={
          expired
            ? "EXPIRED · REFRESH REQUIRED"
            : cached
              ? "SAVED SERVER QUOTE · NOT REFRESHED"
              : "LIVE SERVER QUOTE"
        }
        colors={colors}
        tone={expired ? "amber" : "teal"}
      />
      <View style={styles.metricGrid}>
        <Metric label="DISTANCE" value={formatDistance(quote.trip_distance_meters)} colors={colors} />
        <Metric label="EST. TIME" value={formatDuration(quote.estimated_trip_eta_seconds)} colors={colors} />
        <Metric label="TOTAL FARE" value={formatMoney(quote.fare.total_minor, quote.fare.currency)} colors={colors} />
      </View>
      <MetricRow
        label="Base fare"
        value={formatMoney(quote.fare.base_minor, quote.fare.currency)}
        colors={colors}
      />
      <MetricRow
        label="Terrain adjustment"
        value={formatMoney(quote.fare.terrain_adjustment_minor, quote.fare.currency)}
        colors={colors}
      />
      <Text style={[styles.caption, { color: colors.muted }]}>
        Quote expires {formatTimestamp(quote.expires_at)}
      </Text>
    </View>
  );
}

function Metric({
  label,
  value,
  colors,
}: {
  label: string;
  value: string;
  colors: Palette;
}) {
  return (
    <View style={styles.metric}>
      <Text style={[styles.label, { color: colors.muted }]}>{label}</Text>
      <Text style={[styles.metricValue, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

function MetricRow({
  label,
  value,
  colors,
}: {
  label: string;
  value: string;
  colors: Palette;
}) {
  return (
    <View style={[styles.metricRow, { borderColor: colors.border }]}>
      <Text style={[styles.caption, { color: colors.muted }]}>{label}</Text>
      <Text style={[styles.caption, styles.metricRowValue, { color: colors.text }]}>
        {value}
      </Text>
    </View>
  );
}

function isCachedOwnedOrder(
  value: unknown,
  ownerId: string,
): value is CachedOwnedOrder {
  return (
    isRecord(value) &&
    value.ownerId === ownerId &&
    isPassengerOrder(value.order)
  );
}

function isCachedQuote(value: unknown): value is {
  status: "ok";
  quote: PassengerQuote;
} {
  if (!isRecord(value) || value.status !== "ok" || !isRecord(value.quote)) {
    return false;
  }
  const quote = value.quote;
  const fare = quote.fare;
  const fareByTier = quote.fare_by_tier_minor;
  const terrainAdjustments = quote.terrain_adjustments_minor;
  return (
    typeof quote.quote_id === "string" &&
    typeof quote.expires_at === "string" &&
    typeof quote.vehicle_tier === "string" &&
    ["BODA_BODA", "SMALL_CAR_TAXI", "MINIBUS_BUS", "CARGO_LORRY"].includes(
      quote.vehicle_tier,
    ) &&
    typeof quote.terrain_type === "string" &&
    ["PAVED", "GRAVEL", "MUD_TRACK"].includes(quote.terrain_type) &&
    typeof quote.order_mode === "string" &&
    ["NORMAL", "EMERGENCY"].includes(quote.order_mode) &&
    isFiniteNumber(quote.trip_distance_meters) &&
    isFiniteNumber(quote.estimated_trip_eta_seconds) &&
    isRecord(fare) &&
    typeof fare.currency === "string" &&
    isFiniteNumber(fare.total_minor) &&
    isFiniteNumber(fare.base_minor) &&
    isFiniteNumber(fare.terrain_adjustment_minor) &&
    isRecord(fareByTier) &&
    ["BODA_BODA", "SMALL_CAR_TAXI", "MINIBUS_BUS", "CARGO_LORRY"].every(
      (tier) => isFiniteNumber(fareByTier[tier]),
    ) &&
    isRecord(terrainAdjustments) &&
    ["PAVED", "GRAVEL", "MUD_TRACK"].every((terrain) =>
      isFiniteNumber(terrainAdjustments[terrain]),
    )
  );
}

function isPaymentIntent(value: unknown): value is PaymentIntent {
  return (
    isRecord(value) &&
    typeof value.intent_id === "string" &&
    typeof value.idempotency_key === "string" &&
    ["trip_fare", "mileage_topup", "wallet_topup", "enterprise_topup"].includes(
      String(value.purpose),
    ) &&
    ["mpesa_stk", "mpesa_c2b"].includes(String(value.payment_method)) &&
    typeof value.payer_id === "string" &&
    ["guest", "client", "driver", "admin", "operator"].includes(
      String(value.payer_role),
    ) &&
    (typeof value.payer_phone_e164 === "string" ||
      value.payer_phone_e164 === null) &&
    (typeof value.order_id === "string" || value.order_id === null) &&
    isFiniteNumber(value.amount_minor) &&
    typeof value.currency === "string" &&
    typeof value.provider === "string" &&
    (typeof value.checkout_request_id === "string" ||
      value.checkout_request_id === null) &&
    (typeof value.merchant_request_id === "string" ||
      value.merchant_request_id === null) &&
    (typeof value.provider_receipt_number === "string" ||
      value.provider_receipt_number === null) &&
    typeof value.account_reference === "string" &&
    [
      "initiated",
      "pending_provider",
      "succeeded",
      "failed",
      "cancelled",
      "expired",
      "refunded",
    ].includes(String(value.status)) &&
    (typeof value.result_code === "string" ||
      typeof value.result_code === "number" ||
      value.result_code === null) &&
    (typeof value.result_desc === "string" || value.result_desc === null) &&
    isRecord(value.metadata) &&
    typeof value.created_at === "string" &&
    typeof value.updated_at === "string"
  );
}

function isLanguageCatalog(
  value: unknown,
): value is { status: "ok"; languages: LanguageMetadata[] } {
  return (
    isRecord(value) &&
    value.status === "ok" &&
    Array.isArray(value.languages) &&
    value.languages.every(
      (language) =>
        isRecord(language) &&
        typeof language.code === "string" &&
        typeof language.english_name === "string" &&
        typeof language.native_name === "string" &&
        Array.isArray(language.aliases) &&
        language.aliases.every((alias) => typeof alias === "string") &&
        (language.category === "regional_indigenous" ||
          language.category === "national_official") &&
        Array.isArray(language.countries) &&
        language.countries.every(
          (country) =>
            isRecord(country) &&
            typeof country.iso2 === "string" &&
            typeof country.name === "string" &&
            typeof country.flag === "string",
        ) &&
        typeof language.has_custom_ui_bundle === "boolean",
    )
  );
}

async function cacheOwnedOrder(
  runtime: KonaRuntime,
  ownerId: string,
  order: PassengerOrder,
): Promise<void> {
  await runtime.offlineStorage.putEntity("passenger-order", "active", {
    ownerId,
    order,
  } satisfies CachedOwnedOrder);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function errorMessage(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "normalized" in error
  ) {
    const normalized = (error as { normalized?: unknown }).normalized;
    if (
      typeof normalized === "object" &&
      normalized !== null &&
      "error" in normalized
    ) {
      const detail = (normalized as { error?: unknown }).error;
      if (
        typeof detail === "object" &&
        detail !== null &&
        "message" in detail &&
        typeof (detail as { message?: unknown }).message === "string"
      ) {
        return (detail as { message: string }).message;
      }
    }
  }
  return error instanceof Error ? error.message : "The request could not be completed.";
}

function formatMoney(minor: number, currency: string): string {
  return `${currency} ${(minor / 100).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDistance(meters: number): string {
  return meters >= 1_000
    ? `${(meters / 1_000).toFixed(1)} km`
    : `${Math.round(meters)} m`;
}

function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `${minutes} min`;
}

function formatTimestamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "unknown" : date.toLocaleString();
}

function formatOrderStatus(status: PassengerOrder["status"]): string {
  return status.replace(/_/g, " ");
}

const styles = StyleSheet.create({
  root: {
    gap: 12,
    paddingBottom: 20,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 10,
    paddingVertical: 6,
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandMark: {
    width: 44,
    height: 44,
    borderWidth: 1,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  brandK: { fontSize: 24, fontWeight: "900" },
  brandName: { fontSize: 16, fontWeight: "900", letterSpacing: 1 },
  controls: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  ussdFallback: { fontSize: 11, fontWeight: "800", letterSpacing: 0.6 },
  stepper: { flexDirection: "row", gap: 7, paddingVertical: 2 },
  step: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 7,
    justifyContent: "center",
  },
  stepText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.5 },
  content: { gap: 12 },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 12,
  },
  cardHeading: { gap: 4 },
  eyebrow: { fontSize: 10, fontWeight: "800", letterSpacing: 1 },
  title: { fontSize: 19, fontWeight: "800" },
  body: { fontSize: 14, lineHeight: 21 },
  caption: { fontSize: 12, lineHeight: 18 },
  label: { fontSize: 11, fontWeight: "800", letterSpacing: 0.7 },
  presetRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  actionButton: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: { fontSize: 11, fontWeight: "800", letterSpacing: 0.3 },
  pill: {
    alignSelf: "flex-start",
    minHeight: 30,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 10,
    paddingVertical: 6,
    justifyContent: "center",
  },
  pillText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.45 },
  routeInputGroup: { gap: 7 },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  coordinateRow: { flexDirection: "row", gap: 8 },
  coordinateInput: { flex: 1, minWidth: 0 },
  routeSketch: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 90,
  },
  routeStops: { alignItems: "center", justifyContent: "center", height: 62 },
  routeDot: { width: 11, height: 11, borderRadius: 7 },
  routeLine: { height: 28, borderLeftWidth: 2, borderStyle: "dashed" },
  routeLabels: { flex: 1, minWidth: 0, gap: 13 },
  choice: {
    minHeight: 44,
    paddingHorizontal: 11,
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 8,
  },
  quoteBox: { borderWidth: 1, borderRadius: 9, padding: 12, gap: 10 },
  metricGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  metric: { flex: 1, minWidth: 90, gap: 4 },
  metricValue: { fontSize: 16, fontWeight: "800" },
  metricRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
  },
  metricRowValue: { textAlign: "right", flexShrink: 1, fontWeight: "700" },
  actionStack: { gap: 8 },
  orderStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  etaBox: { borderWidth: 1, borderRadius: 8, padding: 12, gap: 5 },
  confirmBox: { borderWidth: 1, borderRadius: 8, padding: 12, gap: 10 },
  summaryBox: { borderWidth: 1, borderRadius: 8, padding: 12, gap: 8 },
  feedback: { borderWidth: 1, borderRadius: 8, padding: 12 },
  modalScrim: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.78)",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
  },
  modalCard: {
    width: "100%",
    maxWidth: 460,
    borderWidth: 1,
    borderRadius: 12,
    padding: 18,
    gap: 14,
  },
  languageModal: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "85%",
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    gap: 10,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  languageList: { flex: 1 },
  languageItem: {
    minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
    justifyContent: "center",
    gap: 2,
    paddingVertical: 6,
  },
});
