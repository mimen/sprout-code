import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ArrowUpIcon } from "lucide-react";
import { useRef } from "react";

import type { DraftId } from "../../composerDraftStore";
import { ComposerSurface, composerMainSurfaceClassName } from "../chat/ComposerSurface";
import { ForkInboxComposer } from "../chat/ForkInboxComposer";

/** The reply box: in the same place on every entry, naming the bot it reaches. */
export function InboxReply(props: {
  threadRef: ScopedThreadRef;
  draftId: DraftId;
  bot: string;
  value: string;
  onChange: (value: string) => void;
  /** Whether there is something to send: words or files. */
  ready: boolean;
  disabled: boolean;
  onSend: () => void;
  /** Stops the bot, while it works on this and there is nothing to send. */
  onStop?: (() => void) | undefined;
}) {
  const gt = useGT();
  const formRef = useRef<HTMLFormElement>(null);
  const { ready, onSend } = props;
  const label = gt`Reply to ${{ bot: props.bot }}`;
  const send = () => {
    if (ready && !props.disabled) onSend();
  };
  return (
    <ComposerSurface.Shell>
      <ComposerSurface.Host>
        <form
          ref={formRef}
          data-chat-composer-form="true"
          data-chat-composer-main-surface="true"
          className={composerMainSurfaceClassName("flex items-end gap-1 py-1.5 pe-2")}
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          <div className="min-w-0 flex-1">
            <ForkInboxComposer
              compact={false}
              draftId={props.draftId}
              environmentId={props.threadRef.environmentId}
              threadId={props.threadRef.threadId}
              ariaLabel={label}
              placeholder={label}
              disabled={props.disabled}
              value={props.value}
              onChange={props.onChange}
              composerFormRef={formRef}
              onSubmit={send}
            />
          </div>
          {props.onStop && !ready ? (
            <button
              type="button"
              aria-label={gt`Stop ${{ bot: props.bot }}`}
              disabled={props.disabled}
              onClick={props.onStop}
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-destructive/90 text-white shadow-xs shadow-destructive/24 inset-shadow-control-highlight outline-none hover:bg-destructive focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-64"
            >
              <span aria-hidden className="size-2.5 rounded-xs bg-current" />
            </button>
          ) : (
            <button
              type="submit"
              aria-label={gt`Send reply`}
              disabled={!ready || props.disabled}
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-message-action text-message-action-foreground outline-none hover:bg-message-action-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:bg-muted disabled:text-muted-foreground"
            >
              <ArrowUpIcon aria-hidden className="size-4" />
            </button>
          )}
        </form>
      </ComposerSurface.Host>
    </ComposerSurface.Shell>
  );
}
