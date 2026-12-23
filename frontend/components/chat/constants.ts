import type { IconName } from "@/components/ui/icons";
import type { PanelName } from "@/lib/panels";

export const CHAT_COPY = {
  brand: "dYna",
  navigation: "Task navigation",
  newTask: "New",
  toolsLabel: "TOOLS",
  historyLabel: "Recent tasks",
  noTasks: "No tasks yet",
  historyError: "Could not load tasks.",
  taskError: "Could not load task.",
  requestError: "Could not start task.",
  multiAgent: "Multi-agent system",
  heading: "Set a goal. Agents do the work.",
  subtitle: "Research, code, reports and email. Watch everything live and get real files.",
  placeholder: "Ask dYna",
  placeholderReply: "Reply dYna",
  addTools: "Add tools",
  send: "Send",
  photoOnly: "What is in this image?",
  continue: "Continue",
  cancel: "Cancel",
  menu: "Open sidebar",
  hideSidebar: "Hide sidebar",
  showSidebar: "Show sidebar",
  toolsNeededTitle: "This task needs some tools",
  toolsNeededSubtitle: "Turn these on, then press Continue.",
  approvalCardTitle: "Email needs your approval",
  approvalCardText:
    "No email is sent until you approve it. Turn approval on to continue.",
  toolNeededLabel: "Needed",
  toolReadyLabel: "Ready",
  toolsReady: "Tools ready",
  close: "Close sidebar",
  pin: "Pin",
  unpin: "Unpin",
  rename: "Rename",
  share: "Share",
  copyLink: "Copy link",
  copied: "Copied",
  lock: "Lock",
  unlock: "Unlock",
  lockedChats: "Locked chats",
  delete: "Delete",
  save: "Save",
  renameTaskTitle: "Rename task",
  deleteTaskTitle: "Delete this task?",
  deleteTaskBody:
    "will be permanently removed from your recent tasks. This can't be undone.",
  taskNameRequired: "Task name can't be empty.",
  taskNameLabel: "Task name",
  taskActions: "Task actions",
  approval: "Require approval",
  approvalOn: "On",
  approvalOff: "Off",
  working: "Agents are working...",
  workingStatus: "Working",
  reconnecting: "Reconnecting...",
  connectionLost: "Connection to the server was lost. Your task may still be running.",
  reconnect: "Reconnect",
  toolLog: "Tool log",
  waiting: "Waiting",
  inProgress: "In progress",
  failed: "Task failed",
  tryAgain: "Try again",
  retry: "Retry",
  waitingApproval: "Waiting for approval",
  approvalNeeded: "Approval needed",
  approve: "Approve",
  reject: "Reject",
  approving: "Approving...",
  rejecting: "Rejecting...",
  emailApproved: "Email approved",
  emailRejected: "Email rejected",
  alreadyDecided: "This approval was already decided.",
  approvalRefreshFailed: "Could not reload the approval state.",
  timeLabel: "Time",
  toolsUsedLabel: "Tools used",
  completedLabel: "Completed",
  managerSubtitle: "Executed your task using multiple tools",
  finalAnswerHeading: "Final answer",
  emailSentTo: "Email sent to",
  downloadFailed: "Download failed.",
  attachments: "Attachments",
  search: { name: "Web search", description: "Search the internet" },
  files: { name: "Files", description: "Create and read files" },
  code: { name: "Code", description: "Run code" },
  email: { name: "Email", description: "Send email" },
} as const;

export type ToolName = "Web search" | "Files" | "Code" | "Email";

export const TOOL_OPTIONS: {
  name: ToolName;
  description: string;
  icon: IconName;
}[] = [
  { name: CHAT_COPY.search.name, description: CHAT_COPY.search.description, icon: "search" },
  { name: CHAT_COPY.files.name, description: CHAT_COPY.files.description, icon: "file" },
  { name: CHAT_COPY.code.name, description: CHAT_COPY.code.description, icon: "code" },
  { name: CHAT_COPY.email.name, description: CHAT_COPY.email.description, icon: "mail" },
];

export const ACTIVE_STATUSES = ["queued", "running", "waiting_approval"] as const;
export const FINAL_STATUSES = ["completed", "failed"] as const;
export const EASE = [0.215, 0.61, 0.355, 1] as const;

/** How the agent's steps arrive in the chat. Agreed with the owner: do not change with the design. */
export const STEP_MOTION = {
  ease: [0.22, 1, 0.36, 1],
  /** the first step stays alone this long before the agent's words start */
  dwellMs: 700,
  /** the approval card opens out of the steps line and folds back into it */
  approval: 0.45,
} as const;

/** Popups opened from the login row at the bottom of the sidebar. */
export type AccountMenuItem = {
  label: string;
  href: string;
  icon: IconName;
  /** popup name; without one the item is a normal link */
  panel?: PanelName;
};

export const ACCOUNT_MENU: AccountMenuItem[] = [
  { label: "AI Employees", href: "/employees", icon: "users", panel: "employees" },
  // shown only while MARKETPLACE_ENABLED is on in the backend
  { label: "AI Marketplace", href: "/marketplace", icon: "users" },
  {
    label: "Analytics & Agent Performance",
    href: "/analytics",
    icon: "chart",
    panel: "analytics",
  },
  { label: "Cost Manager", href: "/costs", icon: "wallet", panel: "costs" },
  { label: "Approval Center", href: "/approvals", icon: "shield", panel: "approvals" },
  { label: "Settings", href: "/settings", icon: "gear", panel: "settings" },
];

/** Text size of a reply; the steps above it use the same one. */
export const REPLY_SIZE = "text-[15px] max-lg:text-[16px]";
