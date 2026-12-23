"use client";

import {
  FormEvent,
  KeyboardEvent,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import Image from "next/image";
import { useSiteMotion } from "../components/ui/Motion";
import { HoverTrackList } from "../components/ui/motion/primitives";
import { FORGE_SPRINGS } from "../design-system/motionPresets";
import { m } from "motion/react";
import { transitionContent } from "../../lib/client/contentTransitions";
import {
  ArrowLeft,
  BriefcaseBusiness,
  Check,
  ClipboardPlus,
  FolderKanban,
  History,
  LockKeyhole,
  MessageSquarePlus,
  MoreHorizontal,
  Paperclip,
  Send,
  Smile,
  Trash2,
  X,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";

import {
  conversationKey,
  createMailboxState,
  mailboxReducer,
} from "../../features/messages/mailboxStore.mjs";
import { createLatestRequestCoordinator } from "../../lib/client/latestRequest.mjs";
import { fetchForgeJson } from "../ai/forgeApiClient";
import { CandidateMessageCard } from "./CandidateMessageCard";
import { cardHref, MessageCardLink, JobPreview, WorkItemPreview, type MessagePreviewTarget } from "./MessageCardPreview";
import { assignableProjectRoles, projectRoleLabels } from "../projects/projectHubTypes";
import type { UserDirectoryEntry } from "../auth/singleUserAuth";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useDialogs } from "../components/DialogProvider";
import { ActionBar } from "../components/ui/ActionBar";
import { Button, ButtonLink, IconButton } from "../components/ui/Button";
import { safeBusinessReturnPath } from "../login/returnTo";
import { ChoiceSelect } from "../components/ui/ChoiceSelect";
import { UpdatedValue } from "../components/ui/UpdatedValue";
import { DialogPresence, Dialog, Drawer, ModalShell, OverlayBody, OverlayHeader } from "../components/ui/Dialog";
import { Field } from "../components/ui/Field";
import { InlineNotice } from "../components/ui/InlineNotice";
import { Menu, MenuItem } from "../components/ui/Menu";
import { PersonAvatar } from "../components/ui/PersonAvatar";
import { usePopoverLifecycle } from "../components/ui/Popover";
import { SectionHeader } from "../components/ui/SectionHeader";
import { SplitPaneWorkspace } from "../components/ui/SplitPaneWorkspace";
import { StatusTag } from "../components/ui/StatusTag";
import { useTransientToast } from "../components/ui/useTransientToast";
import {
  EMPTY_RECRUITMENT_WORKSPACE,
  type RecruitmentApiResponse,
  type RecruitmentWorkspace,
} from "../recruitment/recruitmentTypes";

type Message = {
  id: string;
  senderUsername: string;
  recipientUsername: string;
  content: string;
  messageType: "text" | "project_card" | "recruitment_card" | "file";
  referenceId: string;
  metadata: Record<string, string>;
  createdAt: string;
  readAt: string;
};

type ConversationThread = {
  partnerUsername: string;
  lastMessage: string;
  lastMessageType: Message["messageType"];
  lastMessageAt: string;
  unreadCount: number;
};

type RecruitmentCardKind = "candidate" | "job";
function candidateCardOptions(candidates: RecruitmentWorkspace["candidates"]) {
  const labelCounts = new Map<string, number>();
  const detailCounts = new Map<string, number>();
  const options = candidates.map(candidate => {
    const label = `${candidate.name} · ${candidate.currentTitle || "职位待确认"}`;
    const detail = [candidate.location, candidate.phone && `尾号 ${candidate.phone.slice(-4)}`].filter(Boolean).join(" · ");
    const fullLabel = `${label} · ${detail}`;
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
    detailCounts.set(fullLabel, (detailCounts.get(fullLabel) ?? 0) + 1);
    return { value: candidate.id, label, detail, fullLabel };
  });
  return options.map(({ value, label, detail, fullLabel }) => {
    if (labelCounts.get(label) === 1) return { value, label };
    if (detail && detailCounts.get(fullLabel) === 1) return { value, label, detail };
    return { value, label, detail: [detail, `档案号 ${value}`].filter(Boolean).join(" · ") };
  });
}

const previewTitles = { project: "项目详情", "work-item": "待办详情", job: "岗位详情" };
const roles: Readonly<Record<string, string>> = projectRoleLabels;

const EMPTY_MESSAGES: Message[] = [];
const EMOJI_OPTIONS = ["👍", "👏", "✅", "🙏", "💡", "🎯", "🚀", "📌", "👀", "🤝", "💬", "😊", "🎉", "⚠️", "❓", "❤️"];

function UserAvatar({
  user,
  className = "",
}: {
  user: UserDirectoryEntry;
  className?: string;
}) {
  return (
    <span className={`message-avatar ${className}`.trim()}>
      {user.avatarKey ? (
        <Image
          alt=""
          fill
          sizes="42px"
          src={`/api/profile/avatar?username=${encodeURIComponent(user.username)}`}
          unoptimized
        />
      ) : <PersonAvatar name={user.displayName || user.username} size="md" />}
    </span>
  );
}

function formatTime(value: string) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

export function MessagesWorkspace({
  canCreateWorkItem,
  canUseRecruitmentCards,
  currentUser,
  currentUsername,
  initialContacts,
  initialUnreadCounts,
  initialThreads,
  projects,
}: {
  canCreateWorkItem: boolean;
  canUseRecruitmentCards: boolean;
  currentUser: UserDirectoryEntry;
  currentUsername: string;
  initialContacts: UserDirectoryEntry[];
  initialUnreadCounts: Record<string, number>;
  initialThreads: ConversationThread[];
  projects: Array<{ id: string; name: string; accessRole: string }>;
}) {
  const dialogs = useDialogs();
  const router = useRouter();
  const motion = useSiteMotion();
  const pendingConversation = useRef<{key:string;inputMode:"pointer"|"keyboard";received:boolean}|null>(null);
  const searchParams = useSearchParams();
  const [mobilePanel, setMobilePanel] = useState<"directory" | "conversation">(() => searchParams.get("with") ? "conversation" : "directory");
  const mobileView = useRef<HTMLElement>(null);
  const mobileBack = useRef<HTMLButtonElement>(null);
  const [contacts, setContacts] = useState(initialContacts);
  const [mailboxState, dispatchMailbox] = useReducer(
    mailboxReducer,
    {
      selectedPartner: searchParams.get("with") || initialThreads[0]?.partnerUsername || "",
      messagesByPartner: {},
      threads: initialThreads,
      unreadCounts: initialUnreadCounts,
      errorByPartner: {},
    },
    createMailboxState,
  );
  const selectedUsername = mailboxState.selectedPartner as string;
  const messages = (mailboxState.messagesByPartner[conversationKey(selectedUsername)] ?? EMPTY_MESSAGES) as Message[];
  const threads = mailboxState.threads as ConversationThread[];
  const unreadCounts = mailboxState.unreadCounts as Record<string, number>;
  const errorKey = selectedUsername ? conversationKey(selectedUsername) : "";
  const error = String(mailboxState.errorByPartner[errorKey] || "");
  useTransientToast(error, "error", { key: "messages-workspace-error" });
  const [drafts, setDrafts] = useState(new Map<string,string>());
  const draft = drafts.get(errorKey) ?? "";
  const setDraft = (value:string) => setDrafts(current => new Map(current).set(errorKey,value));
  const [readingAt, setReadingAt] = useState<string | null>(null);
  const [projectToSend, setProjectToSend] = useState("");
  const [projectRole, setProjectRole] = useState("contributor");
  const [loadedRecruitmentWorkspace, setRecruitmentWorkspace] = useState<RecruitmentWorkspace | null>(null);
  const recruitmentWorkspace = canUseRecruitmentCards ? loadedRecruitmentWorkspace : null;
  const [recruitmentCardKind, setRecruitmentCardKind] = useState<RecruitmentCardKind>("candidate");
  const [recruitmentCardId, setRecruitmentCardId] = useState("");
  const [preview, setPreview] = useState<MessagePreviewTarget | null>(null);
  const [recruitmentError, setRecruitmentError] = useState("");
  const previewProject = preview?.kind === "project" ? projects.find(project => project.id === preview.id) : null;
  const [loading, setLoading] = useState(Boolean(initialThreads.length));
  const [sending, setSending] = useState(false);
  const [showClearDialog, setShowClearDialog] = useState(false);
  const [showNewDialog, setShowNewDialog] = useState(() => searchParams.get("compose") === "1");
  const newConversationTrigger = useRef<HTMLButtonElement>(null);
  const [showProjectSender, setShowProjectSender] = useState(false);
  const [showRecruitmentSender, setShowRecruitmentSender] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const emojiTrigger = useRef<HTMLButtonElement>(null);
  const emojiPicker = useRef<HTMLDivElement>(null);
  const dismissEmoji = useCallback(() => setShowEmojiPicker(false), []);
  usePopoverLifecycle({ open: showEmojiPicker, onDismiss: dismissEmoji, surfaceRef: emojiPicker, triggerRef: emojiTrigger });
  const [contactSearch, setContactSearch] = useState("");
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState("");
  const [attaching, setAttaching] = useState(false);
  const [actioningMessage, setActioningMessage] = useState("");
  const [deletingMessage, setDeletingMessage] = useState(false);
  const [actionedMessages, setActionedMessages] = useState<Set<string>>(new Set());
  const [visibleMessageCount, setVisibleMessageCount] = useState(80);
  const fileRef = useRef<HTMLInputElement>(null);
  const filePartner = useRef("");
  const streamRef = useRef<HTMLDivElement>(null);
  const historyAnchorRef = useRef<{ height: number; top: number } | null>(null);
  const composingRef = useRef(false);
  const compositionEndedRef = useRef(0);
  const projectSelectRef = useRef<HTMLButtonElement>(null), recruitmentKindRef = useRef<HTMLButtonElement>(null), newConversationRef = useRef<HTMLInputElement>(null);
  const [mailboxCoordinator] = useState(createLatestRequestCoordinator);
  const [conversationCoordinator] = useState(createLatestRequestCoordinator);
  const selectedUsernameRef = useRef(selectedUsername);

  useEffect(() => {
    selectedUsernameRef.current = selectedUsername;
  }, [selectedUsername]);

  useEffect(() => {
    if (!canUseRecruitmentCards) return;
    let cancelled = false;
    void (async () => {
      try {
        const { response, data } = await fetchForgeJson<RecruitmentApiResponse>("/api/recruitment-os", { cache: "no-store" });
        if (!response.ok || !data.workspace) throw new Error(data.error || "招聘资料加载失败。");
        if (!cancelled) {
          setRecruitmentError("");
          setRecruitmentWorkspace({ ...EMPTY_RECRUITMENT_WORKSPACE, ...data.workspace });
        }
      } catch (cause) {
        if (!cancelled) {
          setRecruitmentWorkspace(null);
          setRecruitmentError(cause instanceof Error ? cause.message : "招聘资料加载失败。");
        }
      }
    })();
    return () => { cancelled = true; };
  }, [canUseRecruitmentCards]);

  function closeNewDialog(restoreTrigger = true) {
    setShowNewDialog(false);
    const url = new URL(window.location.href);
    if (url.searchParams.get("compose") !== "1") return;
    url.searchParams.delete("compose");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    if (restoreTrigger) requestAnimationFrame(() => newConversationTrigger.current?.focus({preventScroll:true}));
  }

  function selectConversation(username: string) {
    setMobilePanel("conversation");
    if (window.matchMedia?.("(max-width: 1023px)").matches) {
      requestAnimationFrame(() => mobileBack.current?.focus({ preventScroll: true }));
    }
    if(conversationKey(username)!==conversationKey(selectedUsernameRef.current))pendingConversation.current={key:conversationKey(username),inputMode:motion.getInputMode(),received:false};
    const previous = selectedUsernameRef.current;
    if (previous && conversationKey(previous) !== conversationKey(username)) {
      conversationCoordinator.invalidate(conversationKey(previous));
      setReadingAt(null);
      filePartner.current = "";
      if (fileRef.current) fileRef.current.value = "";
      historyAnchorRef.current = null;
      setProjectToSend("");
      setRecruitmentCardId("");
      setShowProjectSender(false);
      setShowRecruitmentSender(false);
      setShowEmojiPicker(false);
      setShowClearDialog(false);
      setClearError("");
    }
    selectedUsernameRef.current = username;
    setVisibleMessageCount(80);
    dispatchMailbox({ type: "select", partner: username });
  }

  function returnToDirectory() {
    setMobilePanel("directory");
    requestAnimationFrame(() => {
      const selectedThread = mobileView.current?.querySelector<HTMLButtonElement>(".message-contact-list [aria-pressed='true']");
      (selectedThread ?? newConversationTrigger.current)?.focus({ preventScroll: true });
    });
  }

  useEffect(()=>{
    const pending=pendingConversation.current;
    if(!pending||pending.key!==conversationKey(selectedUsername))return;
    if(loading||!pending.received)return;
    pendingConversation.current=null;
    transitionContent({kind:"detail",direction:1,entryOnly:true,update:()=>{},region:()=>streamRef.current,enabled:motion.enabled&&pending.inputMode==="pointer",reducedMotion:motion.reducedMotion});
  },[loading,messages,motion,selectedUsername]);

  function invalidateConversation(partner: string) {
    const key = conversationKey(partner);
    conversationCoordinator.invalidate(key);
    if (conversationKey(selectedUsernameRef.current) === key) setLoading(false);
  }

  function reportConversationError(partner: string, caught: unknown, fallback: string) {
    const error = caught instanceof Error ? caught.message : fallback;
    dispatchMailbox({ type: "error-set", partner, error });
  }

  const previewIsOpen = useEffectEvent(() => preview !== null);
  const focusId = searchParams.get("message");
  useEffect(() => {
    if (previewIsOpen()) return;
    const stream = streamRef.current;
    const message = focusId ? document.getElementById(`message-${focusId}`) : null;
    if (!stream || !message) return;
    const streamBounds = stream.getBoundingClientRect();
    const messageBounds = message.getBoundingClientRect();
    stream.scrollTo({
      behavior: "smooth",
      top: stream.scrollTop + messageBounds.top - streamBounds.top - stream.clientHeight / 2 + messageBounds.height / 2,
    });
  }, [messages, focusId]);

  const selectedContact = contacts.find(
    (user) => user.username.toLowerCase() === selectedUsername.toLowerCase(),
  );
  const matchingContacts = contacts.filter((contact) => `${contact.displayName} ${contact.username}`.toLowerCase().includes(contactSearch.trim().toLowerCase()));
  const latestMessageId = messages[messages.length - 1]?.id ?? "";
  const anchorIndex = readingAt ? messages.findIndex(item => item.id === readingAt) : -1;
  const received = anchorIndex < 0 ? 0 : messages.length - anchorIndex - 1;
  const renderedCount = visibleMessageCount + received;
  const repeatedNames = new Set<string>();
  const distinctNames = new Set<string>();
  for (const person of contacts) {
    if (person.displayName && distinctNames.has(person.displayName)) repeatedNames.add(person.displayName);
    distinctNames.add(person.displayName);
  }

  const applyDirectory = useCallback((directory?: UserDirectoryEntry[]) => {
    if (!directory) return;
    setContacts(directory.filter(
      (user) => user.username.toLowerCase() !== currentUsername.toLowerCase(),
    ));
  }, [currentUsername]);

  const loadMailbox = useCallback(
    async (silent = false) => {
      const lease = mailboxCoordinator.begin("mailbox");
      try {
        const { response, data } = await fetchForgeJson<{
          directory?: UserDirectoryEntry[];
          unreadCounts?: Record<string, number>;
          threads?: ConversationThread[];
          error?: string;
        }>("/api/messages", {
          cache: "no-store",
          signal: lease.signal,
        });
        if (!mailboxCoordinator.isCurrent(lease, "mailbox")) return;
        if (!response.ok) throw new Error(data.error || "暂时无法读取私信。");
        applyDirectory(data.directory);
        dispatchMailbox({
          type: "mailbox-received",
          threads: data.threads,
          unreadCounts: data.unreadCounts ?? {},
        });
      } catch (caught) {
        if (!silent && mailboxCoordinator.isCurrent(lease, "mailbox")) {
          dispatchMailbox({
            type: "error-set",
            partner: "",
            error: caught instanceof Error ? caught.message : "暂时无法读取私信。",
          });
        }
      }
    },
    [applyDirectory, mailboxCoordinator],
  );

  const loadConversation = useCallback(
    async (partner: string, silent = false) => {
      if (!partner) return;
      const key = conversationKey(partner);
      const lease = conversationCoordinator.begin(key);
      const isSelected = conversationKey(selectedUsernameRef.current) === key;
      if (!silent && isSelected) setLoading(true);
      dispatchMailbox({ type: "error-set", partner, error: "" });
      try {
        const { response, data } = await fetchForgeJson<{
          directory?: UserDirectoryEntry[];
          unreadCounts?: Record<string, number>;
          threads?: ConversationThread[];
          messages?: Message[];
          error?: string;
        }>(`/api/messages?with=${encodeURIComponent(partner)}`, {
          cache: "no-store",
          signal: lease.signal,
        });
        if (!conversationCoordinator.isCurrent(
          lease,
          conversationKey(selectedUsernameRef.current),
        )) return;
        if (!response.ok) throw new Error(data.error || "暂时无法读取私信。");
        applyDirectory(data.directory);
        if(pendingConversation.current?.key===key)pendingConversation.current.received=true;
        dispatchMailbox({
          type: "conversation-received",
          partner,
          messages: data.messages ?? [],
          threads: data.threads,
          unreadCounts: data.unreadCounts ?? {},
        });
      } catch (caught) {
        if (!silent && conversationCoordinator.isCurrent(
          lease,
          conversationKey(selectedUsernameRef.current),
        )) {
          dispatchMailbox({
            type: "error-set",
            partner,
            error: caught instanceof Error ? caught.message : "暂时无法读取私信。",
          });
        }
      } finally {
        if (!silent && conversationCoordinator.isCurrent(
          lease,
          conversationKey(selectedUsernameRef.current),
        )) {
          setLoading(false);
        }
      }
    },
    [applyDirectory, conversationCoordinator],
  );

  useEffect(() => {
    if (showClearDialog || clearing) return;
    const sync = () => {
      if (document.visibilityState !== "visible") return;
      if (selectedUsername) {
        void loadConversation(selectedUsername, true);
      } else {
        void loadMailbox(true);
      }
    };
    const initialTimer = window.setTimeout(() => {
      if (selectedUsername) {
        void loadConversation(selectedUsername);
      } else {
        void loadMailbox();
      }
    }, 0);
    const timer = window.setInterval(sync, 12_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(timer);
      if (selectedUsername) {
        conversationCoordinator.invalidate(conversationKey(selectedUsername));
      } else {
        mailboxCoordinator.invalidate("mailbox");
      }
    };
  }, [
    clearing,
    loadConversation,
    loadMailbox,
    mailboxCoordinator,
    conversationCoordinator,
    selectedUsername,
    showClearDialog,
  ]);

  useEffect(() => () => {
    mailboxCoordinator.dispose();
    conversationCoordinator.dispose();
  }, [conversationCoordinator, mailboxCoordinator]);

  useEffect(() => {
    if (previewIsOpen() || readingAt !== null || focusId) return;
    const stream = streamRef.current;
    stream?.scrollTo({ behavior: motion.reducedMotion ? "instant" : "smooth", top: stream.scrollHeight });
  }, [latestMessageId, selectedUsername, mobilePanel, readingAt, focusId, motion.reducedMotion]);

  useLayoutEffect(() => {
    const anchor = historyAnchorRef.current;
    const stream = streamRef.current;
    if (anchor && stream) stream.scrollTop = anchor.top + stream.scrollHeight - anchor.height;
    historyAnchorRef.current = null;
  }, [visibleMessageCount]);

  async function sendMessage(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const content = draft.trim();
    const partner = selectedUsername;
    if (!partner || !content || sending) return;
    invalidateConversation(partner);
    setSending(true);
    dispatchMailbox({ type: "error-set", partner, error: "" });
    try {
      const { response, data } = await fetchForgeJson<{
        message?: Message;
        error?: string;
      }>("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: partner, content }),
      });
      if (!response.ok || !data.message) {
        throw new Error(data.error || "私信发送失败。");
      }
      dispatchMailbox({ type: "message-appended", partner, message: data.message });
      setDrafts(current => {
        if (current.get(errorKey) !== draft) return current;
        const next = new Map(current);
        next.delete(errorKey);
        return next;
      });
      if (conversationKey(selectedUsernameRef.current) === conversationKey(partner)) setReadingAt(null);
    } catch (caught) {
      reportConversationError(partner, caught, "私信发送失败。");
    } finally {
      invalidateConversation(partner);
      setSending(false);
    }
  }

  async function sendProjectCard() {
    const partner = selectedUsername;
    const projectId = projectToSend;
    const capturedRole = projectRole;
    if (!partner || !projectId || sending) return;
    invalidateConversation(partner);
    setSending(true);
    dispatchMailbox({ type: "error-set", partner, error: "" });
    try {
      const { response, data } = await fetchForgeJson<{
        member?: unknown;
        error?: string;
      }>("/api/project-hubs/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          username: partner,
          projectRole: capturedRole,
        }),
      });
      if (!response.ok) throw new Error(data.error || "项目卡发送失败。");
      await loadConversation(partner);
      if (conversationKey(selectedUsernameRef.current) === conversationKey(partner)) {
        setProjectToSend("");
        setShowProjectSender(false);
      }
    } catch (caught) {
      reportConversationError(partner, caught, "项目卡发送失败。");
    } finally {
      invalidateConversation(partner);
      setSending(false);
    }
  }

  async function sendRecruitmentCard() {
    const partner = selectedUsername;
    const referenceKind = recruitmentCardKind;
    const referenceId = recruitmentCardId;
    if (!partner || !referenceId || sending) return;
    let title = "";
    if (referenceKind === "candidate") {
      const selected = recruitmentWorkspace?.candidates.find((item) => item.id === referenceId);
      if (!selected) return;
      title = selected.name;
    } else {
      const selected = recruitmentWorkspace?.jobs.find((item) => item.id === referenceId);
      if (!selected) return;
      title = selected.title;
    }
    invalidateConversation(partner);
    setSending(true);
    dispatchMailbox({ type: "error-set", partner, error: "" });
    try {
      const { response, data } = await fetchForgeJson<{ message?: Message; error?: string }>("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipient: partner,
          content: `分享${referenceKind === "candidate" ? "候选人" : "岗位"}卡片：${title}`,
          messageType: "recruitment_card",
          referenceKind,
          referenceId,
        }),
      });
      if (!response.ok || !data.message) throw new Error(data.error || "招聘卡片发送失败。");
      dispatchMailbox({ type: "message-appended", partner, message: data.message });
      if (conversationKey(selectedUsernameRef.current) === conversationKey(partner)) {
        setRecruitmentCardId("");
        setShowRecruitmentSender(false);
      }
    } catch (caught) {
      reportConversationError(partner, caught, "招聘卡片发送失败。");
    } finally {
      invalidateConversation(partner);
      setSending(false);
    }
  }

  async function answerProjectCard(projectId: string, accept: boolean) {
    const partner = selectedUsername;
    if (!partner) return;
    invalidateConversation(partner);
    try {
      const { response, data } = await fetchForgeJson<{ error?: string }>(
        "/api/project-hubs/members",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId, accept }),
        },
      );
      if (!response.ok) throw new Error(data.error || "项目邀请处理失败。");
      if (accept) router.push(`/projects?id=${encodeURIComponent(projectId)}`);
      else await loadConversation(partner);
    } catch (caught) {
      reportConversationError(partner, caught, "项目邀请处理失败。");
    } finally {
      invalidateConversation(partner);
    }
  }

  async function deleteMessage(messageId: string) {
    const partner = selectedUsername;
    if (!partner || deletingMessage || !(await dialogs.confirm({
      title: "删除这条私信？",
      description: "删除后，这条私信将从你的对话记录中移除。",
      confirmLabel: "删除私信",
      tone: "danger",
    }))) return;
    setDeletingMessage(true);
    invalidateConversation(partner);
    try {
      const { response, data } = await fetchForgeJson<{ error?: string }>(
        "/api/messages",
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId }),
        },
      );
      if (!response.ok) throw new Error(data.error || "私信删除失败。");
      dispatchMailbox({ type: "message-removed", partner, messageId });
    } catch (caught) {
      reportConversationError(partner, caught, "私信删除失败。");
    } finally {
      invalidateConversation(partner);
      setDeletingMessage(false);
    }
  }

  async function clearConversation() {
    if (!selectedUsername || clearing) return;
    const partner = selectedUsername;
    invalidateConversation(partner);
    mailboxCoordinator.invalidate("mailbox");
    setClearing(true);
    setClearError("");
    try {
      const { response, data } = await fetchForgeJson<{ error?: string }>(
        "/api/messages",
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clear: true, partner }),
        },
      );
      if (!response.ok) throw new Error(data.error || "会话清空失败。");
      if (conversationKey(selectedUsernameRef.current) === conversationKey(partner)) {
        selectedUsernameRef.current = "";
      }
      dispatchMailbox({ type: "conversation-cleared", partner });
      setShowClearDialog(false);
    } catch (caught) {
      if (conversationKey(selectedUsernameRef.current) === conversationKey(partner)) {
        setClearError(caught instanceof Error ? caught.message : "会话清空失败。");
      }
    } finally {
      invalidateConversation(partner);
      setClearing(false);
    }
  }

  async function sendAttachment(file: File) {
    const partner = selectedUsername;
    if (!partner || attaching) return;
    invalidateConversation(partner);
    setAttaching(true);
    dispatchMailbox({ type: "error-set", partner, error: "" });
    const form = new FormData();
    form.append("recipient", partner);
    form.append("file", file);
    try {
      const { response, data } = await fetchForgeJson<{
        message?: Message;
        error?: string;
      }>("/api/messages/attachments", { method: "POST", body: form });
      if (!response.ok || !data.message) {
        throw new Error(data.error || "附件发送失败。");
      }
      dispatchMailbox({ type: "message-appended", partner, message: data.message });
    } catch (caught) {
      reportConversationError(partner, caught, "附件发送失败。");
    } finally {
      invalidateConversation(partner);
      setAttaching(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (composingRef.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    // Some IMEs emit compositionend before the candidate-confirming Enter.
    if (event.key === "Enter" && compositionEndedRef.current > 0 && event.timeStamp - compositionEndedRef.current < 100) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  }

  async function convertMessageToAction(message: Message) {
    if (actioningMessage) return;
    const partner = selectedUsername;
    setActioningMessage(message.id);
    dispatchMailbox({ type: "error-set", partner, error: "" });
    const linkedProjectId = projects.some(
      (project) => project.id === message.metadata.projectId,
    ) ? message.metadata.projectId : "";
    const sender = message.senderUsername.toLowerCase() === currentUsername.toLowerCase()
      ? currentUsername
      : message.senderUsername;
    const titleSource = message.messageType === "file"
      ? `跟进附件：${message.metadata.name || message.content}`
      : message.messageType === "project_card"
        ? `处理项目：${message.metadata.projectName || message.content}`
        : message.content;
    const originPath = `/messages?with=${encodeURIComponent(partner)}&message=${encodeURIComponent(message.id)}`;
    try {
      const { response, data } = await fetchForgeJson<{ error?: string }>("/api/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "work-item",
          itemType: "follow-up",
          projectId: linkedProjectId,
          assignedTo: currentUsername,
          sourceType: "message",
          sourceId: message.id,
          title: titleSource.slice(0, 120),
          detail: `来自 @${sender} 的私聊\n${message.content}`,
          metadata: {
            originPath,
            senderUsername: sender,
            conversationWith: partner,
            projectId: linkedProjectId,
          },
        }),
      });
      if (!response.ok) throw new Error(data.error || "无法转为待办。");
      setActionedMessages((current) => new Set(current).add(message.id));
    } catch (cause) {
      reportConversationError(partner, cause, "无法转为待办。");
    } finally {
      setActioningMessage("");
    }
  }

  return (
    <section ref={mobileView} className="message-console" aria-label="站内私信" data-mobile-panel={selectedContact ? mobilePanel : "directory"}>
      <SplitPaneWorkspace className="message-split" sidebarWidth={260} sidebarHeader={
        <SectionHeader
          actions={<form action="/messages" method="get" onSubmit={event => { event.preventDefault(); setShowNewDialog(true); }}>
            {Array.from(searchParams.entries()).filter(([key]) => key !== "compose").map(([key,value],index) =>
              <input key={index} type="hidden" name={key} value={value}/>)}
            <input type="hidden" name="compose" value="1"/>
            <Button ref={newConversationTrigger} actionId="messages-new-conversation" icon={<MessageSquarePlus size={16} strokeWidth={1.8} />} type="submit" size="small">发起对话</Button>
          </form>}
          className="message-directory-header"
          headingLevel={2}
          title={<span className="message-directory-title">最近对话 <StatusTag status="neutral">{threads.length}</StatusTag></span>}
        />
      } sidebar={threads.length === 0 ? (
          <InlineNotice className="message-empty-directory" title="暂无最近对话" />
        ) : (
          <HoverTrackList className="message-contact-list" itemSelector=".ui-button">
            {threads.map((thread) => {
              const contact = contacts.find(
                (user) =>
                  user.username.toLowerCase() ===
                  thread.partnerUsername.toLowerCase(),
              );
              if (!contact) return null;
              const unread =
                unreadCounts[contact.username.toLowerCase()] ??
                thread.unreadCount;
              const active =
                contact.username.toLowerCase() === selectedUsername.toLowerCase();
              return (
                <Button
                  actionId={`messages-open-conversation-${contact.username.toLowerCase()}`}
                  aria-pressed={active}
                  className={active ? "is-active" : ""}
                  key={contact.userId}
                  onClick={() => selectConversation(contact.username)}
                  variant="quiet"
                >
                  <UserAvatar user={contact} />
                  <span className="message-thread-copy">
                    <b title={(contact.displayName || contact.username) + " · @" + contact.username}>
                      {contact.displayName || contact.username}{repeatedNames.has(contact.displayName) && " · @" + contact.username}
                    </b>
                    <small className="message-thread-summary" title={thread.lastMessage}>{thread.lastMessage || ({ project_card: "项目卡片", recruitment_card: "招聘卡片", file: "附件", text: "暂无消息内容" }[thread.lastMessageType])}</small>
                    {formatTime(thread.lastMessageAt) && <time dateTime={thread.lastMessageAt}>{formatTime(thread.lastMessageAt)}</time>}
                  </span>
                  {unread > 0 && (
                    <span aria-label={`${unread}条未读私信`} className="message-unread" role="img" />
                  )}
                </Button>
              );
            })}
          </HoverTrackList>
        )} detail={<div className="message-conversation">
        {selectedContact ? (
          <>
            <div className="message-conversation-heading">
              <Button ref={mobileBack} aria-label="返回对话列表" className="message-mobile-back" icon={<ArrowLeft size={18} />} onClick={returnToDirectory} variant="quiet">返回会话列表</Button>
              <SectionHeader
                actions={<><StatusTag status="neutral"><LockKeyhole size={13} strokeWidth={1.8} /> 私密留存</StatusTag><IconButton actionId="messages-clear-conversation" className="conversation-clear" label="删除对话" onClick={() => setShowClearDialog(true)} title="删除对话" tone="danger"><Trash2 aria-hidden="true" size={16} /></IconButton></>}
                className="conversation-header"
                description={`@${selectedContact.username}`}
                headingLevel={2}
                title={<span className="conversation-title"><UserAvatar user={selectedContact} /><UpdatedValue className="record-change-value" value={selectedContact.userId}>{selectedContact.displayName || selectedContact.username}</UpdatedValue></span>}
              />
            </div>

            <div className="message-stream" data-motion-region="detail" aria-live="polite" ref={streamRef}
              onScroll={({currentTarget: stream}) => {
                const nearEnd = stream.scrollHeight - stream.clientHeight - stream.scrollTop < 40;
                setReadingAt(current => nearEnd ? null : current ?? latestMessageId);
              }}>
              {loading ? (
                <div className="message-loading"><span /><p>正在打开私信通道…</p></div>
              ) : messages.length === 0 ? (
                <InlineNotice className="message-zero" title="暂无消息" />
              ) : (
                <>{messages.length > renderedCount && <Button actionId="messages-load-earlier" className="message-load-earlier" icon={<History size={16} strokeWidth={1.8} />} onClick={() => { const stream = streamRef.current; if (stream) historyAnchorRef.current = { height: stream.scrollHeight, top: stream.scrollTop }; setVisibleMessageCount((count) => count + 80); }} variant="quiet">加载更早的消息（还剩 {messages.length - renderedCount} 条）</Button>}{messages.slice(-renderedCount).map((message, index, rendered) => {
                  const own =
                    message.senderUsername.toLowerCase() ===
                    currentUsername.toLowerCase();
                  const shouldAnimateBubble = !motion.reducedMotion && rendered.length - index <= 12;
                  const isRichCard = message.messageType === "project_card" || message.messageType === "recruitment_card" || message.metadata.kind === "work-item" || message.metadata.kind === "offer-delivery";
                  return (
                    <m.article
                      className={own ? "message-bubble is-own" : "message-bubble"}
                      id={`message-${message.id}`}
                      key={message.id}
                      initial={shouldAnimateBubble ? { opacity: 0, y: isRichCard ? 12 : 8, scale: isRichCard ? 0.96 : 0.98 } : false}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={shouldAnimateBubble ? FORGE_SPRINGS.vivid : { duration: 0 }}
                    >
                      <UserAvatar
                        className="message-bubble-avatar"
                        user={own ? currentUser : selectedContact}
                      />
                      <div className="message-bubble-body">
                      <div className={`message-bubble-content${message.messageType === "project_card" ? " is-project-card" : ""}`}>
                        {message.messageType === "project_card" ? (
                          <section className="message-project-card">
                            <span>项目卡片</span>
                            <h3>{message.metadata.projectName || message.content}</h3>
                            <p>项目角色：{roles[message.metadata.projectRole] || "协作者"}</p>
                            <small>{message.content}</small>
                            {!own && (
                              <div>
                                <Button
                                  actionId={`messages-project-${message.referenceId}-accept`}
                                  icon={<Check size={16} strokeWidth={1.8} />}
                                  onClick={() =>
                                    void answerProjectCard(message.referenceId, true)
                                  }
                                >
                                  接受并进入项目
                                </Button>
                                <Button
                                  actionId={`messages-project-${message.referenceId}-reject`}
                                  icon={<X size={16} strokeWidth={1.8} />}
                                  onClick={() =>
                                    void answerProjectCard(message.referenceId, false)
                                  }
                                  variant="danger"
                                >
                                  拒绝
                                </Button>
                              </div>
                            )}
                            {own && (
                              <MessageCardLink target={{ kind: "project", id: message.referenceId }} onPreview={setPreview}>查看项目</MessageCardLink>
                            )}
                          </section>
                        ) : message.messageType === "recruitment_card" && message.metadata.referenceKind === "candidate" ? (
                          <CandidateMessageCard
                            className="message-recruitment-card"
                            href={cardHref({ kind: "candidate", id: message.referenceId })}
                            title={message.metadata.title || message.content}
                            subtitle={message.metadata.subtitle}
                          />
                        ) : message.messageType === "recruitment_card" ? (
                          <section className="message-recruitment-card">
                            <span>岗位卡片</span>
                            <h3>{message.metadata.title || message.content}</h3>
                            <p>部门 · {message.metadata.subtitle || "待确认"}</p>
                            <MessageCardLink target={{ kind: "job", id: message.referenceId }} onPreview={setPreview}>查看详情</MessageCardLink>
                          </section>
                        ) : message.metadata.kind === "offer-delivery" ? (
                          <section className="message-work-card">
                            <span>{message.metadata.event === "submitted" ? "录用通知书审批" : message.metadata.event === "approved" ? "录用通知书已批准" : "录用通知书已退回"}</span>
                            <h3>{message.metadata.candidateName ? `${message.metadata.candidateName}${message.metadata.positionTitle ? ` · ${message.metadata.positionTitle}` : ""}` : "录用通知书提醒"}</h3>
                            <p>{message.content}</p>
                            {typeof message.metadata.sourcePath === "string" && message.metadata.sourcePath.startsWith("/recruitment?view=offers&") && (
                              <div>
                                <ButtonLink href={safeBusinessReturnPath(message.metadata.sourcePath)} size="small" variant="secondary">
                                  {message.metadata.event === "submitted" ? "去审批" : message.metadata.event === "approved" ? "去发送" : "查看并修改"}
                                </ButtonLink>
                              </div>
                            )}
                          </section>
                        ) : message.metadata.kind === "work-item" ? (
                          <section className="message-work-card">
                            <span>待办事项</span>
                            <h3>{message.content}</h3>
                             <div>
                               <MessageCardLink target={{ kind: "work-item", id: message.referenceId }} onPreview={setPreview} variant="secondary">处理待办</MessageCardLink>
                               {message.metadata.projectId && <MessageCardLink target={{ kind: "project", id: message.metadata.projectId }} onPreview={setPreview} variant="secondary">查看项目</MessageCardLink>}
                             </div>
                          </section>
                        ) : message.messageType === "file" ? (
                          <a
                            className="message-file-card"
                            href={`/api/messages/attachments?id=${encodeURIComponent(message.referenceId)}`}
                          >
                            <span>附件</span>
                            <b>{message.metadata.name || message.content}</b>
                            <small>
                              {Math.max(1, Math.round(Number(message.metadata.size || 0) / 1024))} KB · 下载附件 →
                            </small>
                          </a>
                        ) : (
                          message.content
                        )}
                      </div>
                      <div className="message-bubble-footer">
                      <small className="message-bubble-meta">
                        {own ? "我" : selectedContact.displayName} ·{" "}
                        {formatTime(message.createdAt)}
                        {own && message.readAt ? " · 已读" : ""}
                      </small>
                      <Menu
                        actionId={`messages-message-${message.id}-actions`}
                        className="message-action-menu"
                        label="更多消息操作"
                        portal
                        side="top"
                        surfaceClassName="message-action-menu-surface"
                        triggerContent={<MoreHorizontal aria-hidden="true" size={18} strokeWidth={1.8} />}
                      >
                       {canCreateWorkItem && <MenuItem
                         actionId={`messages-message-${message.id}-to-work-item`}
                         disabled={actioningMessage === message.id || actionedMessages.has(message.id)}
                         onSelect={() => void convertMessageToAction(message)}
                      >
                        <ClipboardPlus aria-hidden="true" size={16} strokeWidth={1.8} />
                        {actionedMessages.has(message.id) ? "已转为待办" : actioningMessage === message.id ? "处理中…" : "转为待办"}
                      </MenuItem>}
                      <MenuItem
                        actionId={`messages-message-${message.id}-delete`}
                        disabled={deletingMessage}
                        onSelect={() => void deleteMessage(message.id)}
                        tone="danger"
                      >
                        <Trash2 aria-hidden="true" size={16} strokeWidth={1.8} />
                        删除这条私信
                      </MenuItem>
                      </Menu>
                      </div>
                      </div>
                    </m.article>
                  );
                })}</>
              )}
              {readingAt !== null && latestMessageId && latestMessageId !== readingAt &&
                <Button className="message-jump-latest" size="small" onClick={() => {
                  streamRef.current?.scrollTo({top:streamRef.current.scrollHeight,behavior:"instant"});
                  setReadingAt(null);
                }}>{received > 0 ? `有 ${received} 条新消息，查看最新` : "有新消息，查看最新"}</Button>}
            </div>

            <form className="message-composer" onSubmit={sendMessage}>
              <Field className="message-composer-field" helper="Enter 发送，Shift + Enter 换行" label={`发送给${selectedContact.displayName}的私信`}>
                <textarea
                  maxLength={2_000}
                  onChange={(event) => setDraft(event.target.value)}
                  onCompositionStart={() => { composingRef.current = true; }}
                  onCompositionEnd={(event) => { composingRef.current = false; compositionEndedRef.current = event.timeStamp; }}
                  onKeyDown={handleComposerKeyDown}
                  onKeyUp={(event) => { if (event.key === "Enter") compositionEndedRef.current = 0; }}
                  placeholder="输入私信内容"
                  rows={3}
                  value={draft}
                />
              </Field>
              <input
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.md,.png,.jpg,.jpeg,.webp,.zip"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  const partner = filePartner.current;
                  filePartner.current = "";
                  if (file && partner === selectedUsernameRef.current) void sendAttachment(file);
                }}
                ref={fileRef}
                type="file"
              />
              <ActionBar className="message-composer-actions" label="私信发送操作" surface="inline" leading={`${draft.length} / 2000`}>
                <div className="message-composer-tools">
                  <Button
                    actionId="messages-attach-file"
                    className="message-attach"
                    disabled={attaching || sending}
                    icon={<Paperclip size={16} strokeWidth={1.8} />}
                    loading={attaching}
                    onClick={() => { filePartner.current = selectedUsername; fileRef.current?.click(); }}
                    variant="quiet"
                  >
                    {attaching ? "附件发送中…" : "附件"}
                  </Button>
                  <div className="message-emoji-control">
                    <Button
                      actionId="messages-toggle-emoji"
                      aria-expanded={showEmojiPicker}
                      aria-label="选择表情"
                      className="message-emoji-toggle"
                      icon={<Smile size={16} strokeWidth={1.8} />}
                      onClick={() => setShowEmojiPicker((current) => !current)}
                      ref={emojiTrigger}
                      variant="quiet"
                    >
                      表情
                    </Button>
                    {showEmojiPicker && (
                      <div aria-label="表情选择器" className="message-emoji-picker" ref={emojiPicker} role="group">
                        {EMOJI_OPTIONS.map((emoji) => (
                          <Button
                            actionId={`messages-insert-emoji-${emoji}`}
                            aria-label={`插入表情 ${emoji}`}
                            key={emoji}
                            onClick={() => {
                              setDraft(draft + emoji);
                              setShowEmojiPicker(false);
                              emojiTrigger.current?.focus();
                            }}
                            variant="quiet"
                          >
                            {emoji}
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>
                  {projects.length > 0 && (
                    <Button
                      actionId="messages-open-project-card-dialog"
                      aria-expanded={showProjectSender}
                      aria-haspopup="dialog"
                      className="message-project-toggle"
                      icon={<FolderKanban size={16} strokeWidth={1.8} />}
                      onClick={() => setShowProjectSender(true)}
                      variant="quiet"
                    >
                      项目卡
                    </Button>
                  )}
                  {recruitmentWorkspace && (recruitmentWorkspace.candidates.length > 0 || recruitmentWorkspace.jobs.length > 0) && (
                    <Button
                      actionId="messages-open-recruitment-card-dialog"
                      aria-expanded={showRecruitmentSender}
                      aria-haspopup="dialog"
                      className="message-recruitment-toggle"
                      icon={<BriefcaseBusiness size={16} strokeWidth={1.8} />}
                      onClick={() => setShowRecruitmentSender(true)}
                      variant="quiet"
                    >
                      招聘卡
                    </Button>
                  )}
                </div>
                <Button actionId="messages-send-private" disabled={sending || !draft.trim()} icon={<Send size={16} strokeWidth={1.8} />} loading={sending} type="submit" variant="primary">
                  {sending ? "发送中…" : "发送私信"}
                </Button>
              </ActionBar>
            </form>
          </>
        ) : (
          <InlineNotice className="message-zero is-full"
            title={contacts.length ? (selectedUsername ? "此联系人当前不可用" : "尚未选择对话") : "暂时没有可联系账号"} />
        )}
      </div>} />
      <ConfirmDialog
        busy={clearing}
        description="将清空当前会话的全部消息，无法撤销。"
        error={clearError}
        onCancel={() => {
          if (!clearing) {
            setShowClearDialog(false);
            setClearError("");
          }
        }}
        onConfirm={() => void clearConversation()}
        open={showClearDialog && Boolean(selectedContact)}
        title={`删除与${selectedContact?.displayName || selectedContact?.username || ""}的对话？`}
      />
      <DialogPresence>{preview && <Drawer open size="wide" labelledBy="message-preview-title" className="message-preview-drawer" onClose={() => setPreview(null)}>
        <OverlayHeader title={previewTitles[preview.kind]} headingId="message-preview-title" deepLinkHref={cardHref(preview)} onClose={() => setPreview(null)} />
        <OverlayBody>
          {preview.kind === "project" ? (
            previewProject ? <div className="message-preview-details">
              <h3>{previewProject.name}</h3>
              <dl><div><dt>我的项目角色</dt><dd>{roles[previewProject.accessRole] ?? previewProject.accessRole}</dd></div></dl>
            </div> : <InlineNotice tone="error">当前项目列表中找不到此项目，请在独立页确认访问权限。</InlineNotice>
          ) : preview.kind === "work-item" ? <WorkItemPreview key={preview.id} id={preview.id} />
          : !canUseRecruitmentCards ? <InlineNotice tone="error">当前账号无权查看招聘资料。</InlineNotice>
          : recruitmentError ? <InlineNotice tone="error">{recruitmentError}</InlineNotice>
          : recruitmentWorkspace ? <JobPreview id={preview.id} workspace={recruitmentWorkspace} />
          : <p role="status">正在读取招聘资料…</p>}
        </OverlayBody>
      </Drawer>}</DialogPresence>
      <DialogPresence>{showProjectSender && (
        <ModalShell busy={sending} size="md" className="message-card-send-dialog" closeOnBackdrop={false} initialFocusRef={projectSelectRef} title="发送项目卡" closeLabel="关闭项目卡发送窗口" onClose={() => setShowProjectSender(false)} open
          secondary={<Button actionId="messages-cancel-project-card" disabled={sending} onClick={() => setShowProjectSender(false)}>取消</Button>}
          primary={<Button actionId="messages-send-project-card" disabled={!projectToSend} icon={<Send size={16} strokeWidth={1.8} />} loading={sending} onClick={() => void sendProjectCard()} variant="primary">发送项目卡</Button>}>
            <div className="message-card-send-fields">
              <Field label="选择要发送的项目" required>
                <ChoiceSelect aria-label="选择要发送的项目" onValueChange={setProjectToSend} placeholder="请选择项目" triggerRef={projectSelectRef} value={projectToSend} options={[
                  { value: "", label: "请选择项目" },
                  ...projects.map((project) => ({ value: project.id, label: project.name })),
                ]} />
              </Field>
              <Field label="选择项目角色">
                <ChoiceSelect aria-label="选择项目角色" onValueChange={setProjectRole} value={projectRole} options={assignableProjectRoles.map(role => ({ value: role, label: projectRoleLabels[role] }))} />
              </Field>
            </div>
        </ModalShell>
      )}</DialogPresence>
      <DialogPresence>{showRecruitmentSender && recruitmentWorkspace && (
        <ModalShell busy={sending} size="md" className="message-card-send-dialog" closeOnBackdrop={false} initialFocusRef={recruitmentKindRef} title="发送招聘卡" closeLabel="关闭招聘卡发送窗口" onClose={() => setShowRecruitmentSender(false)} open
          secondary={<Button actionId="messages-cancel-recruitment-card" disabled={sending} onClick={() => setShowRecruitmentSender(false)}>取消</Button>}
          primary={<Button actionId="messages-send-recruitment-card" disabled={!recruitmentCardId} icon={<Send size={16} strokeWidth={1.8} />} loading={sending} onClick={() => void sendRecruitmentCard()} variant="primary">发送招聘卡</Button>}>
            <div className="message-card-send-fields">
              <Field label="选择招聘卡片类型">
                <ChoiceSelect
                  aria-label="选择招聘卡片类型"
                  onValueChange={(next) => {
                    setRecruitmentCardKind(next === "job" ? "job" : "candidate");
                    setRecruitmentCardId("");
                  }}
                  triggerRef={recruitmentKindRef}
                  value={recruitmentCardKind}
                  options={[
                    { value: "candidate", label: "候选人卡片" },
                    { value: "job", label: "岗位卡片" },
                  ]}
                />
              </Field>
              <Field label="选择要发送的招聘卡片" required>
                <ChoiceSelect aria-label="选择要发送的招聘卡片" onValueChange={setRecruitmentCardId} placeholder="请选择" value={recruitmentCardId}
                  searchable={recruitmentCardKind === "candidate"} searchPlaceholder="搜索候选人姓名或职位" options={[
                  { value: "", label: "请选择" },
                  ...(recruitmentCardKind === "candidate"
                    ? candidateCardOptions(recruitmentWorkspace.candidates)
                    : recruitmentWorkspace.jobs.map((job) => ({ value: job.id, label: `${job.title} · ${job.department || "部门待确认"}` }))),
                ]} />
              </Field>
            </div>
        </ModalShell>
      )}</DialogPresence>
      <DialogPresence>{showNewDialog && (
        <Dialog motion="smooth" backdropClassName="forge-dialog-backdrop" className="forge-dialog message-new-dialog" closeOnBackdrop={false} initialFocusRef={newConversationRef} labelledBy="message-new-dialog-title" onClose={() => closeNewDialog()} open>
            <SectionHeader actions={<IconButton actionId="messages-close-new-conversation" label="关闭发起对话窗口" onClick={() => closeNewDialog()}><X size={18} strokeWidth={1.8} /></IconButton>} title={<span id="message-new-dialog-title">发起站内对话</span>} />
            <Field className="message-new-search" label="搜索联系人">
              <input aria-label="搜索昵称或用户名" onChange={(event) => setContactSearch(event.target.value)} placeholder="搜索昵称或用户名" ref={newConversationRef} value={contactSearch} />
            </Field>
            <div className="message-new-list">
              {matchingContacts
                .map((contact) => (
                  <Button
                    actionId={`messages-start-conversation-${contact.username.toLowerCase()}`}
                    key={contact.userId}
                    onClick={() => {
                      selectConversation(contact.username);
                      closeNewDialog(false);
                      setContactSearch("");
                    }}
                    variant="quiet"
                  >
                    <UserAvatar user={contact} />
                    <b>{contact.displayName || contact.username}</b>
                    <small>@{contact.username}</small>
                  </Button>
                ))}
              {matchingContacts.length === 0 && <InlineNotice title="没有匹配的联系人" />}
            </div>
            <ActionBar className="message-dialog-actions" label="发起对话操作"><Button actionId="messages-cancel-new-conversation" icon={<X size={16} strokeWidth={1.8} />} onClick={() => closeNewDialog()}>取消</Button></ActionBar>
        </Dialog>
      )}</DialogPresence>
    </section>
  );
}
