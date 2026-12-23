export function conversationKey(partner) {
  return String(partner ?? "").trim().toLowerCase();
}

export function unreadTotal(counts) {
  return Object.values(counts ?? {}).reduce((sum, value) => sum + (Number(value) || 0), 0);
}

export function reduceUnreadBadge(state, action) {
  switch (action.type) {
    case "success":
      return { count: Number(action.count) || 0, error: "" };
    case "failure":
      return { ...state, error: String(action.error || "") };
    case "hidden":
      return { count: 0, error: "" };
    default:
      return state;
  }
}

export function createMailboxState(input = {}) {
  return {
    selectedPartner: input.selectedPartner ?? "",
    messagesByPartner: { ...(input.messagesByPartner ?? {}) },
    threads: [...(input.threads ?? [])],
    unreadCounts: { ...(input.unreadCounts ?? {}) },
    errorByPartner: { ...(input.errorByPartner ?? {}) },
  };
}

function withoutKey(record, key) {
  const next = { ...record };
  delete next[key];
  return next;
}

function upsertThread(threads, partner, message) {
  const key = conversationKey(partner);
  return [
    {
      partnerUsername: partner,
      lastMessage: message.content,
      lastMessageType: message.messageType,
      lastMessageAt: message.createdAt,
      unreadCount: 0,
    },
    ...threads.filter((thread) => conversationKey(thread.partnerUsername) !== key),
  ];
}

export function mailboxReducer(state, action) {
  const key = conversationKey(action.partner);
  switch (action.type) {
    case "select":
      return { ...state, selectedPartner: action.partner };
    case "mailbox-received":
      return {
        ...state,
        threads: action.threads ?? state.threads,
        unreadCounts: action.unreadCounts ?? state.unreadCounts,
        errorByPartner: { ...state.errorByPartner, "": "" },
      };
    case "conversation-received":
      return {
        ...state,
        messagesByPartner: { ...state.messagesByPartner, [key]: action.messages },
        threads: action.threads ?? state.threads,
        unreadCounts: action.unreadCounts ?? state.unreadCounts,
        errorByPartner: { ...state.errorByPartner, [key]: "" },
      };
    case "message-appended": {
      const current = state.messagesByPartner[key] ?? [];
      return {
        ...state,
        messagesByPartner: {
          ...state.messagesByPartner,
          [key]: [...current.filter((message) => message.id !== action.message.id), action.message],
        },
        threads: upsertThread(state.threads, action.partner, action.message),
        errorByPartner: { ...state.errorByPartner, [key]: "" },
      };
    }
    case "message-removed":
      return {
        ...state,
        messagesByPartner: {
          ...state.messagesByPartner,
          [key]: (state.messagesByPartner[key] ?? []).filter((message) => message.id !== action.messageId),
        },
      };
    case "conversation-cleared":
      return {
        ...state,
        selectedPartner: conversationKey(state.selectedPartner) === key ? "" : state.selectedPartner,
        messagesByPartner: withoutKey(state.messagesByPartner, key),
        threads: state.threads.filter((thread) => conversationKey(thread.partnerUsername) !== key),
        unreadCounts: withoutKey(state.unreadCounts, key),
        errorByPartner: withoutKey(state.errorByPartner, key),
      };
    case "error-set":
      return {
        ...state,
        errorByPartner: { ...state.errorByPartner, [key]: action.error },
      };
    default:
      return state;
  }
}
