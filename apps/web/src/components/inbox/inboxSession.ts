import { create } from "zustand";

/** How long an answer waits before it leaves, so it can be taken back. */
const INBOX_UNDO_WINDOW_MS = 6_000;

export type InboxSubmissionKind = "answer" | "dismiss" | "send" | "reply" | "thread";

export interface InboxPending {
  readonly id: string;
  readonly kind: InboxSubmissionKind;
  readonly label: string;
}

interface InboxSubmission extends Omit<InboxPending, "id"> {
  /** What it closes, by version. It leaves the list now and comes back if this does not go through. */
  readonly closes: readonly string[];
  /** The entry stays open on the server, as a draft does while its bot reads a reply. */
  readonly staysOpen?: boolean;
  /** Resolves to why it did not go out, or null once it did and the list was read again. */
  readonly dispatch: () => Promise<string | null>;
}

interface Session {
  /** Versions of entries this tab closed. */
  readonly closed: ReadonlySet<string>;
  /** Why an entry came back, by version. */
  readonly errors: ReadonlyMap<string, string>;
  readonly pending: readonly InboxPending[];
  /** The entry an undo brought back, for the page to open again. */
  readonly returned: string | null;
}

const EMPTY: Session = { closed: new Set(), errors: new Map(), pending: [], returned: null };
export const useInboxSession = create<Session>(() => EMPTY);

function reopen(closes: readonly string[], error: string | null) {
  useInboxSession.setState((state) => {
    const errors = new Map(state.errors);
    for (const id of closes) {
      if (error) errors.set(id, error);
      else errors.delete(id);
    }
    return {
      closed: new Set([...state.closed].filter((id) => !closes.includes(id))),
      errors,
      // A failure waits in the list. The user may be reading the next entry by now.
      returned: error === null ? (closes[0] ?? null) : state.returned,
    };
  });
}

/**
 * Submissions wait out the undo window in the order they were made. Each leaves once: undoing takes
 * it out, and leaving the page sends whatever still waits.
 */
export function createInboxSubmissions(windowMs: number) {
  let nextId = 0;
  const waiting = new Map<
    string,
    { readonly submission: InboxSubmission; readonly timer: ReturnType<typeof setTimeout> }
  >();
  const publish = () =>
    useInboxSession.setState({
      pending: Array.from(waiting, ([id, { submission }]) => ({
        id,
        kind: submission.kind,
        label: submission.label,
      })),
    });
  const take = (id: string) => {
    const entry = waiting.get(id);
    if (!entry) return undefined;
    clearTimeout(entry.timer);
    waiting.delete(id);
    publish();
    return entry.submission;
  };
  const send = async (id: string) => {
    const submission = take(id);
    if (!submission) return;
    const error = await submission.dispatch();
    if (error !== null) return reopen(submission.closes, error);
    if (submission.staysOpen) return;
    // The list says what is open from here on. A failed delivery can bring a draft back.
    useInboxSession.setState((state) => ({
      closed: new Set([...state.closed].filter((closed) => !submission.closes.includes(closed))),
    }));
  };
  return {
    submit(submission: InboxSubmission) {
      const id = String(++nextId);
      useInboxSession.setState((state) => {
        const errors = new Map(state.errors);
        for (const id of submission.closes) errors.delete(id);
        return { closed: new Set([...state.closed, ...submission.closes]), errors, returned: null };
      });
      waiting.set(id, { submission, timer: setTimeout(() => void send(id), windowMs) });
      publish();
    },
    undoLatest() {
      const id = [...waiting.keys()].at(-1);
      const submission = id === undefined ? undefined : take(id);
      if (submission) reopen(submission.closes, null);
      return submission !== undefined;
    },
    flush() {
      for (const id of waiting.keys()) void send(id);
    },
  };
}

export const inboxSubmissions = createInboxSubmissions(INBOX_UNDO_WINDOW_MS);

/** What the user typed as a task's outcome, by request, until it goes out. */
export const useInboxOutcomes = create<Record<string, string>>(() => ({}));
