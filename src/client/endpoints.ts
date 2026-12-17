export const API_V1 = '/api/v1';

export const endpoints = {
  accounts: {
    guestSessions: `${API_V1}/accounts/guest-sessions`,
    refreshSession: `${API_V1}/accounts/sessions/refresh`,
    logoutSession: `${API_V1}/accounts/sessions/logout`,
    guestSession: (id: string) => `${API_V1}/accounts/guest-sessions/${id}`,
    convertGuest: (id: string) =>
      `${API_V1}/accounts/guest-sessions/${id}/convert`,
    profileMe: `${API_V1}/accounts/profiles/me`,
    organizations: `${API_V1}/accounts/organizations`,
    organizationContracts: (orgId: string) =>
      `${API_V1}/accounts/organizations/${orgId}/contracts`,
    organizationMembers: (orgId: string) =>
      `${API_V1}/accounts/organizations/${orgId}/members`,
    organizationTokens: (orgId: string) =>
      `${API_V1}/accounts/organizations/${orgId}/tokens`,
    reserveOrganizationAllowance:
      `${API_V1}/accounts/organizations/tokens/reserve`,
    settleOrganizationAllowance:
      `${API_V1}/accounts/organizations/tokens/settle`,
  },
  i18n: {
    languages: `${API_V1}/i18n/languages`,
    bundle: `${API_V1}/i18n/bundle`,
    // [AUDIT_DEPENDENCY] `/api/v1/i18n/bundle/:languageCode` is not present;
    // the verified route accepts `?locale=<code>`.
    translate: `${API_V1}/i18n/translate`,
  },
  speech: {
    transcribe: `${API_V1}/speech/transcribe`,
  },
  telemetry: {
    pickupEta: (tripId: string) =>
      `${API_V1}/telemetry/pickup-eta/${tripId}`,
  },
  payments: {
    checkoutStk: `${API_V1}/payments/checkout/stk`,
    intent: (intentId: string) => `${API_V1}/payments/intents/${intentId}`,
    reconcileIntent: (intentId: string) =>
      `${API_V1}/payments/intents/${intentId}/reconcile`,
    refundIntent: (intentId: string) =>
      `${API_V1}/payments/intents/${intentId}/refund`,
    stkCallback: `${API_V1}/payments/callbacks/stk`,
    c2bValidate: `${API_V1}/payments/callbacks/c2b/validate`,
    c2bConfirm: `${API_V1}/payments/callbacks/c2b/confirm`,
    createB2cPayout: `${API_V1}/payments/payouts/b2c`,
    payout: (payoutId: string) => `${API_V1}/payments/payouts/${payoutId}`,
    b2cResultCallback: `${API_V1}/payments/callbacks/b2c/result`,
    b2cTimeoutCallback: `${API_V1}/payments/callbacks/b2c/timeout`,
    cashDebts: `${API_V1}/payments/cash-debts`,
    settleCashDebt: (debtId: string) =>
      `${API_V1}/payments/cash-debts/${debtId}/settle`,
  },
  passenger: {
    quotes: `${API_V1}/passenger/quotes`,
    orders: `${API_V1}/passenger/orders`,
    order: (orderId: string) => `${API_V1}/passenger/orders/${orderId}`,
    cancelOrder: (orderId: string) =>
      `${API_V1}/passenger/orders/${orderId}/cancel`,
  },
  sync: {
    action: `${API_V1}/sync/action`,
    offlineBatch: `${API_V1}/sync/offline-batch`,
    dispatchOffer: (orderId: string) =>
      `${API_V1}/sync/dispatch-offers/${orderId}`,
  },
  community: {
    subscriptions: `${API_V1}/community/subscriptions`,
    subscription: (subscriptionId: string) =>
      `${API_V1}/community/subscriptions/${subscriptionId}`,
    follows: `${API_V1}/community/follows`,
    comments: `${API_V1}/community/comments`,
    moderateComment: (commentId: string) =>
      `${API_V1}/community/comments/${commentId}/moderate`,
  },
  helpline: {
    channels: `${API_V1}/helpline/channels`,
    sessions: `${API_V1}/helpline/sessions`,
    complaints: `${API_V1}/helpline/complaints`,
    complaint: (complaintId: string) =>
      `${API_V1}/helpline/complaints/${complaintId}`,
    updateComplaintStatus: (complaintId: string) =>
      `${API_V1}/helpline/complaints/${complaintId}/status`,
  },
} as const;
