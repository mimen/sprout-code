import {
  type EnvironmentId,
  forkInboxPullRequest,
  type ProjectId,
  PullRequestOperationError,
  type PullRequestRef,
  PullRequestUnavailableError,
  type RepositoryIdentity,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { resolveChangeRequestLinkTarget } from "../changeRequestLinks.ts";
import { sourceControlClients } from "../sourceControlClients.ts";
import type { ForkInboxQuestionItem } from "./forkInboxText.ts";

export interface ForkInboxPullRequestTarget {
  /** Where it is read. Another connected machine when the bot's own has no project for it. */
  readonly environmentId: EnvironmentId;
  readonly reference: PullRequestRef;
  readonly url: string;
  /** Its bot named it, rather than only linking to it. */
  readonly named: boolean;
}

/** The pull request a request is about, where this client can read it, or null for the plain card. */
export function forkInboxPullRequestTarget(input: {
  readonly entry: { readonly environmentId: EnvironmentId; readonly category: string };
  readonly item: ForkInboxQuestionItem;
  readonly projects: ReadonlyArray<{
    readonly id: ProjectId;
    readonly environmentId: EnvironmentId;
    readonly repositoryIdentity?: RepositoryIdentity | null | undefined;
  }>;
  readonly configLoaded: (environmentId: EnvironmentId) => boolean;
  /** The bot's own project, tried first. */
  readonly projectId: ProjectId | undefined;
}): ForkInboxPullRequestTarget | null {
  const { entry, item } = input;
  const question = item.questions.length === 1 ? item.questions[0]! : null;
  if (!question?.forkRevision) return null;
  const found = forkInboxPullRequest(question, entry.category, sourceControlClients);
  const target =
    found &&
    resolveChangeRequestLinkTarget({
      url: found.url,
      projects: input.projects,
      configLoaded: input.configLoaded,
      projectId: input.projectId,
      primaryEnvironmentId: entry.environmentId,
      lendHostProject: true,
    });
  if (!target) return null;
  return {
    environmentId: target.project.environmentId,
    reference: {
      projectId: target.project.id,
      repository: target.repository,
      number: target.number,
      ...(target.host ? { host: target.host } : {}),
    },
    ...found,
  };
}

/** The link to a pull request its bot only named, for the plain card where T3 cannot read it. */
export function forkInboxPullRequestLink(item: ForkInboxQuestionItem): string {
  const question = item.questions.length === 1 ? item.questions[0]! : null;
  const named = question?.forkFacts?.pullRequest;
  const found = named && forkInboxPullRequest(question!, "code", sourceControlClients);
  return found && !question!.forkContext?.includes(found.url)
    ? `\n\n[${named.repository}#${named.number}](${found.url})`
    : "";
}

const isUnavailable = Schema.is(PullRequestUnavailableError);
const isOperationError = Schema.is(PullRequestOperationError);

/** Nobody here can read it, as opposed to a read that failed and may work the next time. */
export const isForkInboxPullRequestUnreadable = (failure: unknown) =>
  isUnavailable(failure) || (isOperationError(failure) && failure.reason === "not-found");
