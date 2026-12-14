import type { ReactNode } from "react";
import type { PendingUserInput } from "../../session-logic";
import { ComposerBanner } from "./ComposerBanner";
import { composerMainSurfaceClassName } from "./ComposerSurface";
import { ForkRequestHeader, ForkRequestContext } from "./ForkDecisionPrompt";
import { useGT } from "gt-react";
import {
  AuthOrchestrationOperateScope,
  AuthProvidersManageScope,
  isManagedDriverAllowed,
} from "@t3tools/contracts";
import type { ForkSignInTarget } from "@t3tools/client-runtime/state/thread-requests";
import { useEnvironment, useEnvironmentProviders } from "../../state/environments";
import { useEnvironmentScope } from "../../state/session";
import { ProviderAuthenticationSection } from "../settings/ProviderAuthenticationSection";
export function ForkInboxSignIn(inbox: ForkSignInTarget) {
  const gt = useGT();
  const { environmentId } = inbox.threadRef;
  const environment = useEnvironment(environmentId);
  const provider = useEnvironmentProviders()
    .get(environmentId)
    ?.find((p) => p.instanceId === inbox.instanceId);
  const manage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const operate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const permitted = manage && operate;
  if (
    !permitted ||
    !environment?.serverConfig ||
    !provider?.enabled ||
    !provider.installed ||
    !provider.setup?.canAuthenticate ||
    !isManagedDriverAllowed(environment.serverConfig.managedPolicy, provider.driver)
  )
    return (
      <p role="status" className="py-2 text-sm text-muted-foreground">
        {permitted ? gt`Provider settings are unavailable` : gt`Limited permissions`}
      </p>
    );
  return (
    <div className="my-2 rounded-lg border bg-background p-3 text-sm">
      <div className="font-medium">
        {provider.displayName ?? provider.driver} · {environment.label}
      </div>
      <ProviderAuthenticationSection
        key={inbox.instanceId}
        environmentId={environmentId}
        environmentLabel={environment.label}
        instanceId={provider.instanceId}
        provider={provider}
        readOnly={false}
        inbox={inbox}
      />
    </div>
  );
}

// Provider authentication can render a form of its own. Keep it outside the message form.
export function ForkSignInComposer({
  prompt,
  threadRef,
  disabled,
  onDismiss,
  navigation,
  reading,
}: {
  prompt: PendingUserInput;
  threadRef: ForkSignInTarget["threadRef"];
  disabled: boolean;
  onDismiss: (requestId: PendingUserInput["requestId"]) => void;
  navigation: ReactNode;
  reading?: boolean | undefined;
}) {
  const question = prompt.questions[0];
  if (!question?.forkSignInInstanceId) return null;
  return (
    <div className="mx-auto w-full min-w-0 max-w-(--chat-content-max-width)">
      <ComposerBanner.Dock>
        <ComposerBanner.Column>
          <ComposerBanner.Attachment>
            <ComposerBanner.Root variant="info">
              <ForkRequestHeader
                question={question.question}
                prompt={prompt}
                threadRef={threadRef}
                disabled={disabled}
                onDismiss={onDismiss}
              />
              <ComposerBanner.Scroll>
                <ComposerBanner.Body className="px-4 pb-1">
                  {!reading && question.forkContext && (
                    <ForkRequestContext
                      text={question.forkContext}
                      question={question.question}
                      expandable
                      threadRef={threadRef}
                      cwd={undefined}
                      className="text-foreground/85"
                    />
                  )}
                  <ForkInboxSignIn
                    threadRef={threadRef}
                    requestId={prompt.requestId}
                    questionId={question.id}
                    instanceId={question.forkSignInInstanceId}
                  />
                </ComposerBanner.Body>
              </ComposerBanner.Scroll>
            </ComposerBanner.Root>
          </ComposerBanner.Attachment>
        </ComposerBanner.Column>
      </ComposerBanner.Dock>
      <div className={composerMainSurfaceClassName()}>{navigation}</div>
    </div>
  );
}
